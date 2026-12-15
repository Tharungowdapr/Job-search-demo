export function selectedResumeIdForJob(jobId, profile = {}, selections = {}) {
  return (jobId && selections[jobId]) || profile.activeResumeId || null;
}
