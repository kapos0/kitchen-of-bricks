/**
 * Single source of truth for Brick'kitchen open-source authorship and support links.
 *
 * Setup note for Mehmet Enes Turhan:
 * - After creating your Buy Me a Coffee account (e.g. https://buymeacoffee.com/kapos0),
 *   update `buyMeACoffeeHandle` below if you picked a different username.
 * - After activating GitHub Sponsors at https://github.com/sponsors/kapos0,
 *   the GitHub Sponsors link works automatically with zero extra changes.
 */
export const CREATOR_INFO = {
  appName: "Brick'kitchen",
  authorName: 'Mehmet Enes Turhan',
  githubHandle: 'kapos0',
  repoSlug: 'kapos0/kitchen-of-bricks',
  repoUrl: 'https://github.com/kapos0/kitchen-of-bricks',
  issuesUrl: 'https://github.com/kapos0/kitchen-of-bricks/issues',
  releasesUrl: 'https://github.com/kapos0/kitchen-of-bricks/releases',
  githubSponsorsUrl: 'https://github.com/sponsors/kapos0',
  /** Change this handle if your Buy Me a Coffee username differs from "kapos0" */
  buyMeACoffeeHandle: 'kapos0',
  buyMeACoffeeUrl: 'https://buymeacoffee.com/kapos0',
  licenseShort: 'AGPLv3',
  licenseSpdx: 'AGPL-3.0-or-later',
  licenseUrl: 'https://github.com/kapos0/kitchen-of-bricks/blob/main/LICENSE',
  copyrightYear: 2026,
} as const;
