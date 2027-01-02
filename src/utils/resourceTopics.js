/*
 * Display names for the fixed resource topics, the same as the backend's
 * RESOURCE_TOPICS. The admin picker loads them from GET /admin/resources/topics;
 * students cannot call that route, so their cards read the names from here.
 */
const RESOURCE_TOPIC_NAMES = {
  hackathon_fundamentals: 'Hackathon Fundamentals',
  problem_discovery: 'Problem Discovery',
  problem_validation: 'Problem Validation',
  solution_ideation: 'Solution Ideation',
  product_planning: 'Product Planning',
  product_development: 'Product Development',
  testing_refinement: 'Testing & Refinement',
  pitching_storytelling: 'Pitching & Storytelling',
  documentation_submission: 'Documentation & Submission',
}

/** The topic's display name; an unknown key reads as words ("new_topic" → "New topic"). */
export function topicName(key) {
  if (!key) return ''
  if (RESOURCE_TOPIC_NAMES[key]) return RESOURCE_TOPIC_NAMES[key]
  const words = String(key).replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
