export const LWL_CATEGORIES = {
  Move: [
    "endurance",
    "strength",
    "mobility",
    "sport",
    "outdoor_recreation",
    "physical_skill",
    "rehabilitation"
  ],

  Learn: [
    "reading",
    "structured_study",
    "language",
    "puzzles",
    "educational_media",
    "lectures",
    "practical_learning"
  ],

  Create: [
    "music",
    "textile_crafts",
    "visual_arts",
    "writing",
    "building",
    "performing_arts",
    "other_crafts"
  ],

  Connect: [
    "conversation",
    "shared_activity",
    "social_outing",
    "gathering",
    "community",
    "volunteering",
    "mentoring"
  ],

  Reflect: [
    "prayer",
    "scripture",
    "worship",
    "meditation",
    "journaling",
    "spiritual_study",
    "retreat"
  ],

  Explore: [
    "local_discovery",
    "nature",
    "travel",
    "new_activity",
    "historical_discovery",
    "cultural_discovery"
  ],

  Culture: [
    "recorded_music",
    "film",
    "television",
    "fiction",
    "video_games",
    "spectator_sports",
    "live_music",
    "performing_arts",
    "museums",
    "festivals"
  ],

  Challenge: [
    "physical",
    "intellectual",
    "creative",
    "social",
    "personal"
  ]
};

export function isValidCategory(
  dimension,
  category
) {
  return (
    LWL_CATEGORIES[dimension]?.includes(category)
    ?? false
  );
}
