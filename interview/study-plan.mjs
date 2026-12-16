export const DEFAULT_STUDY_MINUTES = 90;

function dateKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}

/**
 * Create a day-by-day practice plan from now until the interview date,
 * with one block per day (default 90 minutes).
 */
export function createStudyPlan({
  interviewDate,
  topics = [],
  dailyMinutes = DEFAULT_STUDY_MINUTES,
  now = new Date(),
  startHour = 19, // 7pm local UTC block by default
} = {}) {
  const target = new Date(interviewDate);
  if (!Number.isFinite(target.getTime()))
    throw new Error("Invalid interview date.");
  const minutes = Math.max(15, Number(dailyMinutes) || DEFAULT_STUDY_MINUTES);
  const topicList = topics.length ? [...topics] : ["dsa", "projects"];
  const blocks = [];
  let day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  const end = new Date(target);
  end.setUTCHours(0, 0, 0, 0);
  let index = 0;
  while (day.getTime() <= end.getTime() && blocks.length < 60) {
    const dayTopics = [topicList[index % topicList.length]];
    if (topicList.length > 1 && blocks.length === 0)
      dayTopics.push(topicList[1]);
    const start = new Date(day);
    start.setUTCHours(startHour, 0, 0, 0);
    blocks.push({
      id: `study-${dateKey(day)}`,
      date: dateKey(day),
      startAt: start.toISOString(),
      durationMinutes: minutes,
      topics: dayTopics,
      done: false,
    });
    day = new Date(day.getTime() + 86_400_000);
    index += 1;
  }
  return {
    interviewDate: target.toISOString(),
    dailyMinutes: minutes,
    topics: topicList,
    blocks,
    createdAt: now.toISOString(),
  };
}

/**
 * Rebalance remaining blocks when the interview date moves. Completed blocks
 * stay untouched.
 */
export function rebalanceStudyPlan({
  plan,
  newInterviewDate,
  now = new Date(),
} = {}) {
  const completed = plan.blocks.filter((block) => block.done);
  const remainingTopics = plan.blocks.flatMap((block) => block.topics);
  const uniqueTopics = [...new Set(remainingTopics)];
  const fresh = createStudyPlan({
    interviewDate: newInterviewDate,
    topics: uniqueTopics,
    dailyMinutes: plan.dailyMinutes,
    now,
  });
  const completedIds = new Set(completed.map((block) => block.id));
  const blocks = [
    ...completed,
    ...fresh.blocks.filter((block) => !completedIds.has(block.id)),
  ].sort((a, b) => a.startAt.localeCompare(b.startAt));
  return {
    ...plan,
    interviewDate: fresh.interviewDate,
    topics: uniqueTopics,
    blocks,
    rebalancedAt: now.toISOString(),
  };
}

export function completeStudyBlock(plan, id) {
  const block = plan.blocks.find((item) => item.id === id);
  if (!block) throw new Error("Study block not found.");
  block.done = true;
  block.completedAt = new Date().toISOString();
  return block;
}

export function studyCoverage(plan) {
  const planned = new Set(plan.blocks.flatMap((block) => block.topics));
  const covered = new Set(
    plan.blocks.filter((block) => block.done).flatMap((block) => block.topics),
  );
  const topics = [...new Set([...(plan.topics || []), ...planned])];
  const missing = topics.filter((topic) => !covered.has(topic));
  const doneMinutes = plan.blocks
    .filter((block) => block.done)
    .reduce((sum, block) => sum + block.durationMinutes, 0);
  const totalMinutes = plan.blocks.reduce(
    (sum, block) => sum + block.durationMinutes,
    0,
  );
  return {
    topics,
    covered: topics.filter((topic) => covered.has(topic)),
    missing,
    percent: topics.length
      ? Math.round(((topics.length - missing.length) / topics.length) * 100)
      : 100,
    doneMinutes,
    totalMinutes,
    blocksDone: plan.blocks.filter((block) => block.done).length,
    blocksTotal: plan.blocks.length,
  };
}

export function studyCalendarBlocks(plan) {
  return plan.blocks
    .filter((block) => !block.done)
    .map((block) => ({
      kind: "study",
      title: `Interview practice: ${block.topics.join(", ")}`,
      startAt: block.startAt,
      durationMinutes: block.durationMinutes,
      blockId: block.id,
    }));
}
