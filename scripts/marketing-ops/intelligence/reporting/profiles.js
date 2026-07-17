'use strict';

const PROFILES = Object.freeze({
  executive_daily: Object.freeze({
    id: 'executive_daily',
    title: 'CRBOX Marketing Intelligence Daily',
    maxFindings: 12,
    categoryBoosts: Object.freeze({
      conversion_health: 1.25,
      tracking_quality: 1.15,
      paid_media: 1.1,
      organic_search: 1,
      data_quality: 1
    })
  }),
  seo_weekly: Object.freeze({
    id: 'seo_weekly',
    title: 'CRBOX SEO Weekly Intelligence',
    maxFindings: 20,
    categoryBoosts: Object.freeze({
      organic_search: 1.4,
      opportunity: 1.25,
      data_quality: 1.1
    })
  }),
  paid_media_deep_dive: Object.freeze({
    id: 'paid_media_deep_dive',
    title: 'CRBOX Paid Media Deep Dive',
    maxFindings: 20,
    categoryBoosts: Object.freeze({
      paid_media: 1.35,
      conversion_health: 1.25,
      tracking_quality: 1.2
    })
  }),
  conversion_health: Object.freeze({
    id: 'conversion_health',
    title: 'CRBOX Conversion Health',
    maxFindings: 20,
    categoryBoosts: Object.freeze({
      conversion_health: 1.5,
      tracking_quality: 1.3,
      website_behavior: 1.15
    })
  }),
  tracking_quality: Object.freeze({
    id: 'tracking_quality',
    title: 'CRBOX Tracking Quality',
    maxFindings: 20,
    categoryBoosts: Object.freeze({
      tracking_quality: 1.5,
      data_quality: 1.35
    })
  })
});

function getProfile(profileId = 'executive_daily') {
  return PROFILES[profileId] || PROFILES.executive_daily;
}

function scoreForProfile(finding, profile) {
  const boost = profile.categoryBoosts[finding.category] || 1;
  return Math.round(finding.priorityScore * boost);
}

function prioritizeForProfile(findings, profileId = 'executive_daily') {
  const profile = getProfile(profileId);
  return [...findings]
    .map((finding) => ({
      ...finding,
      profilePriorityScore: scoreForProfile(finding, profile)
    }))
    .sort((a, b) => (
      (b.profilePriorityScore - a.profilePriorityScore)
      || (b.priorityScore - a.priorityScore)
      || String(a.title).localeCompare(String(b.title))
    ))
    .slice(0, profile.maxFindings);
}

module.exports = {
  PROFILES,
  getProfile,
  prioritizeForProfile,
  scoreForProfile
};
