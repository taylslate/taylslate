// Taylslate interest labels to Podcast Index category names.
// Keys match INTEREST_SEARCH_TERMS in the discovery category map.
// That map is not imported here. Unknown labels contribute nothing.
// Output is deduped and capped at 20.

const MAX_CATEGORIES = 20;

const INTEREST_CATEGORIES: Record<string, readonly string[]> = {
  "Health & Wellness": ["Health", "Fitness", "Medicine", "Mental Health", "Nutrition", "Health & Fitness"],
  Technology: ["Technology", "Tech News"],
  "Business & Finance": ["Business", "Investing", "Entrepreneurship", "Management", "Marketing"],
  Entertainment: ["TV & Film", "Leisure", "Entertainment News"],
  Sports: ["Sports", "Football", "Basketball", "Baseball", "Soccer"],
  "Parenting & Family": ["Parenting", "Kids & Family"],
  Education: ["Education", "How To", "Courses"],
  "True Crime": ["True Crime"],
  Comedy: ["Comedy", "Comedy Interviews"],
  "Self-Improvement": ["Self-Improvement"],
  "Food & Cooking": ["Food"],
  Travel: ["Places & Travel"],
  Gaming: ["Games", "Video Games"],
  "Fashion & Beauty": ["Fashion", "Beauty"],
  "Politics & News": ["News", "Politics", "Daily News"],
  Science: ["Science", "Natural Sciences", "Physics"],
  Music: ["Music", "Music Commentary", "Music Interviews"],
};

export function categoriesForInterests(interests: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const interest of interests) {
    const mapped = INTEREST_CATEGORIES[interest];
    if (!mapped) continue;
    for (const category of mapped) {
      const key = category.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(category);
      if (out.length >= MAX_CATEGORIES) return out;
    }
  }
  return out;
}
