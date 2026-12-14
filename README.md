# N26

A personal rules-reference website built with Jekyll and vanilla JavaScript,
hosted on GitHub Pages.

## Pages

- **Rule Summary** (`tools/rules.html`): browsable rules with a grouped navigation drawer and links to individual rules.
- **Gang Deployment Options** (`gang-deployment.md`): deployment diagrams and descriptions.
- **Icon Dictionary** (`tools/icons.html`): developer reference for the available icons.

## Run locally

Install Ruby and Bundler, then run:

```bash
bundle install
bundle exec jekyll serve --livereload
```

Open `http://localhost:4000/N26/`. The `/N26` base path is configured in
`_config.yml`.

## Edit rules

Rules are Markdown files in the `rules` collection. The folder structure
determines the navigation hierarchy:

```text
_rules/<group>/<section>.md
_rules/<group>/<section>/<child>.md
```

Groups and their order are defined in `_data/rulesGroups.yml`; each group ID
matches a folder under `_rules/`. Add a file with `title` and `order` in its
front matter to create a section. Child folders can be nested further.

Skills, model subtypes, and weapon traits are stored in `_data/` and rendered
by their respective `_includes/rules-*.html` templates. The rules page renders
content at build time; `assets/js/pageNav.js` builds its drawer from the
resulting HTML. The drawer starts at the top level each time it opens.
The selected rule's breadcrumbs link to its parent rules.
Its search matches navigation entry titles, not rule text or internal anchors.
Matches at the start of a word appear first, with navigation order preserved
within each match type. Individual Skills (A-Z) entries are omitted from
search in favor of their grouped equivalents, but remain navigable and linkable.
Mark other navigation entries with `data-nav-search-exclude` to omit them.
While open, it keeps keyboard focus inside; Escape closes it.

Statuses and conditions are listed in order in `_data/statuses.yml` and
`_data/conditions.yml`. Their IDs and optional aliases preserve links to entries.
The A-Z action reference uses `_data/actions.yml`: each entry has a stable ID,
action type, summary, related Resolve section, and descriptive filter tags.
Tags identify explicitly captured contexts, not all restrictions or requirements.

Rule IDs are public links. A top-level section's ID comes from its file name;
child IDs include the parent ID, such as `actions-engaged`. Markdown can link
to them with a fragment such as `#actions-engaged`. When renaming a file,
heading, or data entry, preserve its old ID as a unique anchor within the
corresponding rule.

After adding rule IDs, run `npm run update-rule-ids` to add them to the
compatibility baseline. This retains old IDs in the baseline so their removal
is still detected.

## Tests

Navigation tests require Node.js 20 or newer. After `bundle install`, install
the test dependencies and Chromium once:

```bash
npm ci
npx playwright install chromium
```

Run `npm test` to build and serve the site on port 49382 and check rule IDs,
links, history, the mobile drawer, keyboard focus, the home link, deployment
layout, and icon presentation.

## Project structure

- `_rules/`: Markdown rules, organized by navigation group.
- `_data/`: YAML content and rule-group configuration.
- `_includes/` and `_layouts/`: shared Jekyll templates.
- `assets/css/` and `assets/js/`: styles and browser scripts.
- `data/`: Jekyll templates that publish selected YAML data as JSON.
- `tools/`: rules and icon-reference pages.
- `_tests/`: Playwright tests and the rule-ID baseline.
- `_site/`: generated site; do not edit it directly.

For Markdown icons, use an `icon` and the matching `icon-*` class from
`assets/css/style.css`. If an icon changes in `assets/js/icons.js`, update its
CSS mask too. JavaScript-generated icons use the `.svg-icon` styles in the
same stylesheet. Liquid is evaluated inside HTML comments, so avoid writing
example Liquid tags in include comments.
