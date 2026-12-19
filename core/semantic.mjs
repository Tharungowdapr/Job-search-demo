// Local semantic similarity (TF-IDF cosine). No external embedding model needed.
// An optional Ollama embeddings provider can be plugged in later; this is the
// always-available fallback and is cached by content hash.
const STOP = new Set([
  "the", "and", "for", "with", "you", "your", "our", "are", "will", "that",
  "this", "from", "have", "has", "was", "were", "not", "but", "all", "can",
  "into", "who", "what", "when", "where", "how", "their", "they", "them",
  "job", "role", "work", "working", "team", "teams", "using", "build",
  "years", "year", "experience", "strong", "skills", "ability", "including",
  "across", "about", "more", "than", "also", "such", "well", "new", "help",
  "make", "made", "need", "needs", "like", "must", "should", "would", "could",
]);

export function tokenizeText(text = "") {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/[\s\-]+/)
    .map((word) => word.replace(/\.+$/g, ""))
    .filter((word) => word.length > 2 && !STOP.has(word));
}

// Small deterministic string hash (FNV-1a) for cache keys.
export function contentHash(text = "") {
  let hash = 0x811c9dc5;
  const value = String(text || "");
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

function termCounts(tokens) {
  const counts = new Map();
  for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
  return counts;
}

export function createSemanticIndex({
  maxCache = 1000,
  idf = new Map(),
} = {}) {
  const cache = new Map();
  let hits = 0;
  let misses = 0;

  function idfFor(token) {
    return idf.get(token) ?? 1;
  }

  function vectorize(text) {
    const key = contentHash(text);
    if (cache.has(key)) {
      hits += 1;
      return cache.get(key);
    }
    misses += 1;
    const tokens = tokenizeText(text);
    const counts = termCounts(tokens);
    const vector = new Map();
    let norm = 0;
    for (const [token, count] of counts) {
      const weight = (1 + Math.log(count)) * idfFor(token);
      vector.set(token, weight);
      norm += weight * weight;
    }
    const packed = { vector, norm: Math.sqrt(norm) || 1 };
    if (cache.size >= maxCache) cache.delete(cache.keys().next().value);
    cache.set(key, packed);
    return packed;
  }

  function cosine(left, right) {
    const a = vectorize(left);
    const b = vectorize(right);
    if (!a.vector.size || !b.vector.size) return 0;
    let dot = 0;
    const [small, large] =
      a.vector.size <= b.vector.size
        ? [a.vector, b.vector]
        : [b.vector, a.vector];
    for (const [token, weight] of small) {
      const other = large.get(token);
      if (other) dot += weight * other;
    }
    return dot / (a.norm * b.norm);
  }

  function setCorpus(texts = []) {
    // Compute IDF from a corpus of documents (optional; improves ranking).
    const df = new Map();
    const docs = texts.map((text) => new Set(tokenizeText(text)));
    for (const set of docs)
      for (const token of set) df.set(token, (df.get(token) || 0) + 1);
    const total = Math.max(1, docs.length);
    idf.clear();
    for (const [token, count] of df)
      idf.set(token, Math.log((total + 1) / (count + 1)) + 1);
    cache.clear();
    return idf;
  }

  function stats() {
    return { size: cache.size, hits, misses };
  }

  function reset() {
    cache.clear();
    hits = 0;
    misses = 0;
  }

  return { vectorize, cosine, setCorpus, stats, reset, idf };
}

export function profileText(profile = {}) {
  const structured = profile.structuredProfile || profile || {};
  const parts = [];
  const pushText = (value) => {
    if (typeof value === "string") {
      if (value.trim()) parts.push(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) pushText(item);
      return;
    }
    if (value && typeof value === "object") {
      for (const key of [
        "name", "title", "description", "oneLiner", "summary",
        "bullets", "tags", "skills", "technologies",
      ]) {
        if (value[key] !== undefined) pushText(value[key]);
      }
    }
  };
  pushText(structured.skills || profile.skills);
  pushText(structured.projects || profile.projects);
  pushText(structured.experience || profile.experience);
  pushText(structured.achievements || profile.achievements);
  return parts.join("\n");
}

export function jobText(job = {}) {
  return `${job.title || ""}\n${job.description || ""}\n${job.company || ""}`.slice(
    0,
    6000,
  );
}

// Shared cache so repeated list renders do not re-vectorize the same text.
const sharedIndex = createSemanticIndex({ maxCache: 2000 });

/** 0-100 semantic match score between a job and the profile text. */
export function semanticScore(job, profile, index = null) {
  const engine = index || sharedIndex;
  const score = engine.cosine(jobText(job), profileText(profile));
  return Math.round(Math.max(0, Math.min(1, score)) * 100);
}
