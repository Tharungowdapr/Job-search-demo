import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const APP_ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.join(APP_ROOT, "data");
const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function privateDir(dataDirectory = DEFAULT_DATA_DIR) {
  return path.resolve(dataDirectory, "resumes");
}

function safeFilename(input) {
  const leaf = path.basename(String(input || "").replaceAll("\\", "/"));
  const cleaned = leaf
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 150);
  if (!cleaned || cleaned === "." || cleaned === "..")
    throw new TypeError("A safe resume filename is required.");
  return cleaned;
}

function validateResume(bytes, filename) {
  if (!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array))
    throw new TypeError("Resume content must be bytes.");
  const content = Buffer.from(bytes);
  if (content.length === 0) throw new TypeError("Resume file is empty.");
  if (content.length > MAX_RESUME_BYTES)
    throw new RangeError(
      `Resume exceeds the ${MAX_RESUME_BYTES / 1024 / 1024} MB size limit.`,
    );

  const ext = path.extname(filename).toLowerCase();
  if (ext === ".pdf") {
    if (
      content.length < 5 ||
      content.subarray(0, 5).toString("ascii") !== "%PDF-"
    ) {
      throw new TypeError(
        "The file extension is PDF, but the file does not have a PDF signature.",
      );
    }
    return { content, ext, mediaType: "application/pdf" };
  }
  if (ext === ".docx") {
    const isZip =
      content.length >= 4 &&
      content[0] === 0x50 &&
      content[1] === 0x4b &&
      [0x03, 0x05, 0x07].includes(content[2]) &&
      [0x04, 0x06, 0x08].includes(content[3]);
    const hasWordDocumentPart = content.includes(
      Buffer.from("word/document.xml"),
    );
    if (!isZip || !hasWordDocumentPart)
      throw new TypeError("The file must be a valid DOCX package.");
    return {
      content,
      ext,
      mediaType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
  }
  throw new TypeError("Only PDF and DOCX resumes are supported.");
}

async function ensurePrivateDirectory(dataDirectory) {
  const intended = privateDir(dataDirectory);
  await fs.mkdir(intended, { recursive: true, mode: 0o700 });
  const actual = await fs.realpath(intended);
  return actual;
}

function containedPath(directory, filename) {
  const target = path.resolve(directory, filename);
  const relative = path.relative(directory, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Resolved path escapes the private resume directory.");
  }
  return target;
}

async function readIndex(directory) {
  const indexPath = containedPath(directory, "index.json");
  try {
    const value = JSON.parse(await fs.readFile(indexPath, "utf8"));
    if (!Array.isArray(value))
      throw new Error("Resume metadata index has an invalid shape.");
    return value;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function writeIndex(directory, entries) {
  const indexPath = containedPath(directory, "index.json");
  const tempPath = containedPath(directory, `.index-${randomUUID()}.tmp`);
  await fs.writeFile(tempPath, JSON.stringify(entries, null, 2), {
    encoding: "utf8",
    mode: 0o600,
    flag: "wx",
  });
  await fs.rename(tempPath, indexPath);
}

/** Save resume bytes privately; the response contains metadata only. */
export async function saveResume({
  bytes,
  filename,
  dataDirectory = DEFAULT_DATA_DIR,
}) {
  const normalizedName = safeFilename(filename);
  const { content, ext, mediaType } = validateResume(bytes, normalizedName);
  const directory = await ensurePrivateDirectory(dataDirectory);
  const id = randomUUID();
  const storedName = `${id}${ext}`;
  const storedPath = containedPath(directory, storedName);
  const metadata = {
    id,
    originalName: normalizedName,
    storedName,
    size: content.length,
    mediaType,
    addedAt: new Date().toISOString(),
  };

  await fs.writeFile(storedPath, content, { mode: 0o600, flag: "wx" });
  try {
    const index = await readIndex(directory);
    await writeIndex(directory, [
      metadata,
      ...index.filter((item) => item.id !== id),
    ]);
  } catch (error) {
    await fs.rm(storedPath, { force: true });
    throw error;
  }
  return publicMetadata(metadata);
}

/** List metadata only. File bytes and internal storage paths are never returned. */
export async function listResumes({ dataDirectory = DEFAULT_DATA_DIR } = {}) {
  let directory;
  try {
    directory = await fs.realpath(privateDir(dataDirectory));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const entries = await readIndex(directory);
  return entries.filter(isMetadataRecord).map(publicMetadata);
}

/** Read one resume by ID for trusted local server-side processing only.
 * Callers must not expose the returned bytes through static files or public APIs. */
export async function readResume({ id, dataDirectory = DEFAULT_DATA_DIR }) {
  if (typeof id !== "string" || !UUID_PATTERN.test(id))
    throw new TypeError("A valid resume ID is required.");
  let directory;
  try {
    directory = await fs.realpath(privateDir(dataDirectory));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const entries = await readIndex(directory);
  const entry = entries.find(
    (item) => item.id === id && isMetadataRecord(item),
  );
  if (!entry) return null;

  const ext =
    entry.mediaType ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ? ".docx"
      : ".pdf";
  const expectedName = `${id}${ext}`;
  if (entry.storedName !== expectedName)
    throw new Error("Resume metadata contains an unsafe storage name.");
  const candidate = containedPath(directory, expectedName);
  let actualPath;
  try {
    actualPath = await fs.realpath(candidate);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const relative = path.relative(directory, actualPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Resume path escapes its private directory.");
  }
  const bytes = await fs.readFile(actualPath);
  return { ...publicMetadata(entry), bytes };
}

/** Delete one resume by its generated ID, after enforcing path containment. */
export async function deleteResume({ id, dataDirectory = DEFAULT_DATA_DIR }) {
  if (typeof id !== "string" || !UUID_PATTERN.test(id))
    throw new TypeError("A valid resume ID is required.");
  const directory = await ensurePrivateDirectory(dataDirectory);
  const entries = await readIndex(directory);
  const entry = entries.find((item) => item.id === id);
  if (!entry) return { deleted: false };

  const ext =
    entry.storedName?.slice(-5).toLowerCase() === ".docx" ? ".docx" : ".pdf";
  const expectedName = `${id}${ext}`;
  if (entry.storedName !== expectedName)
    throw new Error("Resume metadata contains an unsafe storage name.");
  const storedPath = containedPath(directory, expectedName);
  try {
    const actualPath = await fs.realpath(storedPath);
    const relative = path.relative(directory, actualPath);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
      throw new Error("Resume path escapes its private directory.");
    await fs.unlink(actualPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await writeIndex(
    directory,
    entries.filter((item) => item.id !== id),
  );
  return { deleted: true, id };
}

function isMetadataRecord(entry) {
  return (
    entry &&
    typeof entry.id === "string" &&
    UUID_PATTERN.test(entry.id) &&
    typeof entry.originalName === "string" &&
    Number.isInteger(entry.size) &&
    [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ].includes(entry.mediaType) &&
    typeof entry.addedAt === "string"
  );
}

function publicMetadata(entry) {
  return {
    id: entry.id,
    originalName: entry.originalName,
    size: entry.size,
    mediaType: entry.mediaType,
    addedAt: entry.addedAt,
  };
}

export const RESUME_LIMITS = Object.freeze({
  maxBytes: MAX_RESUME_BYTES,
  acceptedExtensions: Object.freeze([".pdf", ".docx"]),
});
