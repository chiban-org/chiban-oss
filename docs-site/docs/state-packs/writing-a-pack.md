---
title: Writing a state pack
sidebar_label: Writing a state pack
description: How a state pack is built and chosen at run time, what each part of a pack declares, from lifecycles, counting and holidays to local options, determinations, agencies and board types, how a pack is tested in the shared suite, and how packs are versioned.
sidebar_position: 10
---

# Writing a state pack

This page is for a developer who wants to change a state pack or write one for another state. `packs/nh`, the New Hampshire pack, is the worked example. `packs/me`, the Maine pack, is a second complete pack and uses most of the features New Hampshire leaves off. `packs/ky`, the Kentucky pack, is the third. It adds a legislative body that takes final action on map amendments, code enforcement board citations, an annual review of conditional use permits and the follow-ups that start on final action. `src/test/packs/xx` is a small pack for the fictional state of Vellmora, which the tests use to reach every mechanism. Most examples on this page come from it. Vellmora's pack is written in TypeScript, because the tests build its variants in code. A state pack writes the same keys in YAML.

Staff read the result on the generated pages for each state: [New Hampshire deadlines](./new-hampshire/deadlines.mdx) and [starters](./new-hampshire/starters.mdx), [Maine deadlines](./maine/deadlines.mdx) and [starters](./maine/starters.mdx), [Kentucky deadlines](./kentucky/deadlines.mdx) and [starters](./kentucky/starters.mdx). Whoever installs the server picks the pack as [choosing a state pack](./choosing-a-pack.md) describes.

When a state's law needs a counting rule, a condition, a recipient, a board or a town choice, the pack declares it as data and the engine reads the declaration. Engine code never names a state's keys.

## How a pack is chosen

A pack is a folder of YAML files that becomes one `StatePack` object. The interface lives in the engine, in `src/features/packs/schema/statePack.ts`. `pnpm packs:generate` checks the YAML and writes what it read to `generated/source.json` in the pack folder, and `packs/nh/index.ts` builds New Hampshire's pack, `NH_PACK`, from that file and the pack's code in `code.ts`. Nothing reads YAML while Chiban runs: the generated source is compiled into the image with the rest of the code.

`src/features/packs/registry.ts` holds a fixed map from pack id to pack, which today is `{ nh: NH_PACK, me: ME_PACK, ky: KY_PACK }`. `activePack()` reads the `CHIBAN_PACK` setting the first time anything asks for the pack and keeps the answer. The setting is read when the server, the worker or a command-line tool runs, not when the image is built, so the same image can serve another state. A blank or missing setting means `nh`. Pages in the browser never read the setting: the server reads the pack and sends them the wording they show. An id that is not in the map stops the first request that needs the pack with a `PACK_INVALID` error. A pack has to be compiled into the image and listed in the registry map before `CHIBAN_PACK` can name it.

Everything the engine reads from a pack goes through the registry: `loadPack()`, `packInfo()`, the holiday calendar, the starters, the license types, the exemption list, the appeal routes and the rest. Outside the pack folders, the only files that import `@packs/nh`, `@packs/me` or `@packs/ky` are the registry, `src/features/packs/registryAbutters.ts`, test support and the demo seed in `src/features/demo`. The field probes in `src/features/packs/probes` are also exempt, because they exercise pack rules on purpose. Tests load another pack with `withPackForTest(pack, run)` or `setActivePackForTest(pack)`.

Unit tests keep state names out of the engine. `packCoupling.test.ts` fails if any other file in `src` or `scripts` imports a pack, names a key that begins `nh.`, `me.` or `ky.`, or uses a New Hampshire board key, the agency role `nh_des`, or a name the engine no longer uses. `vocabularyCoupling.test.ts` fails when an engine file writes a New Hampshire or Maine term, such as "ZBA" or "FOAA", that belongs behind a pack label.

The abutter strategy and resolver are code that runs against the database, so they are kept out of the registry, which loads wherever pack data is needed. `registryAbutters.ts` imports every pack's abutter code for its side effect of registering the strategy and resolver keys a classification names.

## Layout of a pack

| Part | File in `packs/nh` | In the manifest |
| --- | --- | --- |
| Pack id and version, docs folder, labels, portal, spatial reference, records requests, license lookup, rule transitions, and the list of the other files | `pack.yaml` | The id and version |
| Rules | `rules/*.yaml`, one file per area | Yes, `rules` |
| Lifecycles | `lifecycles/*.yaml` | Yes, `lifecycles` |
| Proceeding classifications | `classifications.yaml` | Yes, `classifications` |
| Building code editions | `codeEditions.yaml` | Yes, `codeEditions` |
| Record series | `recordSeries.yaml` and `recordSeriesDefaults.yaml` | Yes, `recordSeries` and `recordSeriesDefaults` |
| Abutter parameters | `abutters/params.yaml` | Yes, `abutterParams` |
| Roles | `roles.yaml` | Yes, `roles` |
| Local options and town facts | `localOptions.yaml` | Yes, `localOptions` |
| Determinations and agency recipients | `determinations.yaml` and `agencyRecipients.yaml` | Yes, `determinations` and `agencyRecipients` |
| Board types | `boardTypes.yaml` | Yes, `boardTypes` |
| Switches, clock groups and hold kinds | `switches.yaml`, `clockGroups.yaml` and `holdKinds.yaml` | Yes, under the same names |
| Link kinds | `linkKinds/*.yaml` | Yes, `linkKinds` |
| Counting policy | `counting.yaml` | No |
| Holidays | `holidays.ts`, named in `code.ts` | No |
| Public records exemptions | `rtkExemptions.yaml` | No |
| Starters | `starters/*.yaml` and `starters/boards/*.yaml` | No |
| Inspection settings for a new town | `starters/inspectionSettings.yaml` | No |
| Order wording | `starters/orderTexts.yaml` | No |
| License types and the default license of each trade permit | `licenseTypes.yaml` and `defaultLicenseTypes.yaml` | No |
| Appeal routes | `appealRoutes.yaml` | No |
| Parcel ID formats | `parcelIdFormats.yaml` | No |
| State building code sections | `stateCodeSections.yaml` | No |
| Rule areas for the docs | `ruleAreas.yaml` | No |
| Functions the data names by key | `code.ts` | No |
| Abutter strategy and resolver | `abutters/*.ts` | No |
| Suite scenarios | `scenarios/` | No, the shared suite reads them |
| The source the generator writes | `generated/source.json` | Holds every part above that is data |
| The import of that source | `source.ts` | No |
| The pack object | `index.ts` | No, it builds the pack from the source |

Maine and Kentucky add `events.yaml` for their pack events, Kentucky adds `lifecycleRoles.yaml` and `restrictionFee.yaml`, and a part that is empty in a pack, such as Maine's state code sections, is written inline in `pack.yaml` as an empty list.

Parts marked No are not checked by the manifest schema. The generator checks them against schemas of their own, `loadPack()` checks most of them again when the pack loads, and all of them except the scenarios reach the engine through the `StatePack` object.

### The files list

`pack.yaml` holds the small parts itself and lists every other file under `files`. Each entry puts a file at a top-level key of the pack, such as `counting`, or at a key of the manifest, such as `manifest.classifications`. A part kept in one file names that file:

```yaml
files:
  manifest.classifications: classifications.yaml
  counting: counting.yaml
```

A list whose items sit in several files names the files in a list, and the generator joins their items in the order the list gives:

```yaml
files:
  manifest.rules:
    - rules/building.yaml
    - rules/appeals.yaml
```

The order is part of the data. Rules, lifecycles and starters keep the order of the list, and keys keep the order they are written in, so moving a file up the list changes the generated source. The generator never looks for files by pattern. Every YAML file in the folder outside `generated/` is listed exactly once, and a file that is not listed is an error. An entry goes no deeper than a manifest key, and a key that comes from a file is not also written in `pack.yaml`.

### What pack YAML may not hold

The generator reads YAML 1.2 with its core schema. `yes`, `no` and a date such as `2027-05-12` stay strings, and `0x1F` and `1e3` read as numbers. A string that YAML would read as a number, a boolean or null is quoted, as Maine's code edition years are (`"2015"`).

A pack file holds one document, with string keys and no anchors, aliases, merge keys, tags or comments. Anchors, aliases and merge keys let one entry borrow from another, and tags make the reader build values the file does not show, so a reviewer would not read what runs. A reason that would go in a comment goes in a `label` or a `citation`, as the rules already do. A part that repeats, such as the same document on several starters, is written out each time.

Keys are checked both ways. A key the contract does not know fails as `unknown key`. The schema on its own would drop it, and a misspelt optional key such as `satisfiedby` would then change a deadline without a word. A key the contract would fill in with a default, such as a classification's `hearing`, is written out, so the generated source and the loaded pack agree on its value.

### Code keys

A pack has two parts that are functions, and the YAML names them by key. `holidays: nh.legal_holidays` in `pack.yaml` names the function under that key in `PACK_CODE.holidays` in `code.ts`, which wraps `nhLegalHolidays` from `holidays.ts`. A rule transition's `remediation` names a function in `PACK_CODE.remediations` the same way. That function lists the tasks to create for each application the transition moves. `PACK_CODE.abutterParams` lists the keys of the abutter parameters the pack's abutter code reads, and each must be in `abutters/params.yaml`. A key is at least two segments joined by dots, written in lowercase letters, digits and underscores, and the first segment starts with a letter. A key that `code.ts` does not have fails with its file and line.

The abutter strategy and resolver are code as well. A classification's abutter specification names them by key, and the strategy reads its numbers from `abutters/params.yaml` by the key of its parameters.

`ruleAreas.yaml` groups the rules for the generated deadline pages. Each area has a `title` and a list of rules written as `<key>@<version>`, such as `nh.bp.decision@1`, and a reference to a rule the manifest does not declare fails.

### Generating the pack

After changing a YAML file or `code.ts`, run these from the repo root, in order:

1. `pnpm packs:generate` checks every pack folder and writes `generated/source.json` in each. When any pack fails, it writes nothing, prints each issue on a line of its own and exits with status 1. A pack folder is any folder under `packs/` with a `pack.yaml` or an `index.ts`. A folder with an `index.ts` and no `pack.yaml` fails, and so does a `code.ts` that does not export `PACK_CODE`.
2. `pnpm docs:generate` brings the generated state pages up to date, as [Steps for a new pack](#steps-for-a-new-pack) describes for a pack other than New Hampshire.

Commit the YAML and the generated source together. `scripts/packs/generatedSources.test.ts` fails with `packs/<id>/generated/source.json is stale; run pnpm packs:generate` when they disagree, as `generatedPages.test.ts` does for the pages.

An issue names the file, the line and column, the path in the pack and the message. A rule that spells `satisfiedBy` as `satisfiedby`, on line 2 of the test pack's rules file, gives:

```
packs/xx/rules.yaml:2:3 manifest.rules.0.satisfiedby: unknown key
```

A check across parts that has no path of its own, such as a transition that names a state its lifecycle lacks, is placed at the entry its message names. A pack that fails gives the same `PACK_INVALID` error with the message "The jurisdiction pack failed its schema" that a bad manifest gives when it loads.

## The manifest and how it loads

Part of New Hampshire's `pack.yaml`, with the start of its list of the manifest's files:

```yaml
manifest:
  id: nh
  version: 0.19.0
docsSlug: new-hampshire
holidays: nh.legal_holidays
files:
  manifest.rules:
    - rules/building.yaml
    - rules/appeals.yaml
    - rules/code.yaml
  manifest.classifications: classifications.yaml
  manifest.codeEditions: codeEditions.yaml
  manifest.recordSeries: recordSeries.yaml
  manifest.recordSeriesDefaults: recordSeriesDefaults.yaml
  manifest.abutterParams: abutters/params.yaml
  manifest.roles: roles.yaml
  manifest.localOptions: localOptions.yaml
  manifest.determinations: determinations.yaml
  manifest.agencyRecipients: agencyRecipients.yaml
  manifest.boardTypes: boardTypes.yaml
```

The `rules` list is the rules of the files under `manifest.rules`, joined in the order listed; the file names more rule files than this excerpt shows. The generator parses the manifest with `PackManifestSchema` before it writes the source, and `loadPack()` parses the active pack's manifest again the first time anything asks for it, and keeps the result. A failure there throws a `PACK_INVALID` error that lists every issue, so a bad pack stops the process instead of producing wrong deadlines.

Besides the shape of each part, the schema checks that the parts agree with each other. No rule appears twice with the same key and version. Every rule key a classification names exists. Every role names something the pack has. Every local option, determination, agency and board type that a rule, classification or role names is declared, and none is declared twice.

`packs/nh/pack.test.ts` runs the same checks as a unit test, plus a rule that every non-town rule cites a URL.

## Rules

Each rule has a `key`, an integer `version`, a `label` and a `citation` with a label and a URL. A key that begins `town.` is a rule the town sets, and it cites "Town rule" with no URL. Every other rule must have a URL.

There are thirteen kinds of rule: `clock`, `gate`, `list_age`, `proximity`, `required_record`, `effect`, `town_setting`, `notice_requirement`, `decision_delivery`, `cease_and_desist`, `civil_penalty`, `cure_notice` and `citation`. A clock is the one that does the most work. This one is the building permit decision deadline:

```yaml
- kind: clock
  key: nh.bp.decision
  version: 1
  label: Building permit decision deadline
  citation:
    label: RSA 155-A:4 IX
    url: https://gc.nh.gov/rsa/html/XII/155-A/155-A-4.htm
  clockType: action_due
  whose: official
  startEvent: application_completed
  length:
    unit: days
    cases:
      - when:
          fact: classification
          in: [nonresidential]
        value: 60
      - when:
          fact: dwellingUnits
          gt: 10
        value: 60
    otherwise: 30
  direction: after
  consequence:
    kind: none_stated
    text: RSA 155-A:4 IX states no consequence for a missed deadline. The application shows as overdue.
  satisfiedBy: [decided, issued]
  extension:
    allowed: false
    note: RSA 155-A:4 IX provides no extension.
  waivable: false
  overridePolicy:
    policy: fixed
```

A clock names the event that starts it (`startEvent`, one of a fixed list), how long it runs (days, months or business days, a stated date, a length that depends on facts about the application, or a length read from a town setting), whether it counts `after` or `before` the event, what happens if it is missed, whether it can be extended or waived, and `overridePolicy`, which says what a town may change:

| Policy | Meaning |
| --- | --- |
| `fixed` | The town cannot change it. |
| `minimum` | The town may only go above the `floor`. |
| `maximum` | The town may only go below the `ceiling`. |
| `delegated_choice` | The law leaves the value to the town, with a `default` and an optional `range`. |
| `locally_prohibited` | The town cannot use it. |

A value that differs from the pack's needs an adopting authority and an adoption date recorded with it. A direction of `before` is allowed only for `notice_lead` and `filing_window` clocks.

A town setting and the clock that reads it work as a pair. `town.bp.validity` is a `town_setting` in months with a `delegated_choice` default of 12. `town.bp.expiration` is a clock whose length is `{ unit: 'months', fromSetting: 'town.bp.validity' }`. The town changes the first under **Settings**, **Town rule settings**, and the whole set of rules appears under **Settings**, **State law**. A clock whose `overridePolicy.policy` is `delegated_choice` must take its length from a town setting with `length.fromSetting`, and the manifest check refuses one with a fixed length.

A clock's `consequence.kind` is one of `none_stated`, `issuance_blocked`, `lapse`, `not_accepted_at_meeting`, `notice_defective`, `amendment_window_opens`, `appeal_untimely`, `enforcement_step_opens`, `void_unless_recorded` or `lifecycle_outcome`. Each carries a `text` that staff read. `lifecycle_outcome` is for a deadline whose passing decides the application, described under [Decided by operation of law](#decided-by-operation-of-law).

## Lifecycles

Every case Chiban keeps runs on a lifecycle that the pack declares: the states a case can be in, the moves between them, who may make each move, what staff record with it and what follows from it. The engine runs what the pack declares and never names a state itself.

The lifecycle files are listed under `manifest.lifecycles` in `pack.yaml`. Each lifecycle has a `key` (the pack prefix, a dot and a name), an integer `version`, a `caseKind`, an `initial` state, its `states` and its `transitions`. A lifecycle for anything other than applications may list the clock rules its cases can run under `clockRules`. This is the start of New Hampshire's records request lifecycle, in `lifecycles/records.yaml`:

```yaml
- key: nh.records_request
  version: 1
  caseKind: records_request
  label: Right-to-Know request
  initial: open
  clockRules: [nh.rtk.response, nh.rtk.stated_time]
  states:
    - key: open
      label: Open
      category: open
    - key: responded
      label: Responded
      category: decided
    - key: awaiting_decision
      label: Waiting for the town's estimated date
      category: open
    - key: closed
      label: Closed
      category: closed_other
      terminal: true
    - key: withdrawn
      label: Withdrawn by the requester
      category: closed_other
      terminal: true
  transitions:
    - key: respond
      label: Respond
      from: open
      to:
        acknowledged: responded
        made_available: responded
        website_reference: responded
        denied: responded
        time_statement: awaiting_decision
      action:
        type: staff_action
        outcomes: [acknowledged, made_available, website_reference, denied, time_statement]
      actors: [official]
      purpose: respond
      citation:
        label: RSA 91-A:4 IV(b)
        url: https://gc.nh.gov/rsa/html/VI/91-A/91-A-4.htm
```

### Case kinds

The case kinds are `application`, `appeal`, `enforcement_case`, `enforcement_order`, `citation`, `inspection`, `records_request`, `project_case`, `town_case` and `recorded_instrument`. Every pack declares a lifecycle for enforcement cases, inspections and records requests, and one for citations when it has a `citation` rule. The generator refuses a pack that leaves one out.

A case takes its lifecycle when it opens and keeps that version:

- an application from its classification's `lifecycleKey`, or from `lifecycleBy` where a town fact chooses between lifecycles;
- an appeal from the appeal route it is filed on;
- an enforcement order from its order rule's `lifecycle`, as New Hampshire's land use and building code orders each name their own;
- any other case from the pack's lifecycle of that kind.

### States

A state has a `key`, a `label` that staff see and a `category`. Queues, status chips, search filters, reports and the portal read the category, never the key:

| Category | Meaning |
| --- | --- |
| `intake` | Filed and not yet taken up. |
| `open` | Being worked on. |
| `decided` | Decided, with nothing yet in force. |
| `active` | In force, such as an issued permit or a served order. |
| `closed_approved` | Ended with the thing granted. |
| `closed_denied` | Ended with the thing refused. |
| `closed_other` | Ended any other way, such as withdrawn or expired. |

A state in one of the three `closed_` categories is marked `terminal: true`, and the generator refuses one that is not, or a terminal state in another category. An inspection's states may use only `intake`, `open`, `closed_approved` and `closed_other`. The key `draft` is reserved for a case before it opens.

A state may also carry `portalLabel`, the words the portal shows in place of a general word for its category; `authority`, the actor that decides while a case is in it; and `optional: { bypass }`, which lets a town switch the state off on the workflow page, with `bypass` naming the transition that goes around it.

### Transitions

A transition is a move from one or more states. Its fields:

| Field | What it holds |
| --- | --- |
| `key`, `label` | The move's key, and the name staff see on its form. |
| `from` | A state, or a list of states. |
| `to` | A state; or a map from each outcome to a state, with `null` for an outcome that leaves the case where it is. Left out, the move records something without changing the state. |
| `action` | The step type, `{ type, ... }`, and its parameters. The step decides what the form asks for and what is stored. |
| `actors` | Who may record the move: a reserved actor, a board type key, a key the pack declares under `lifecycleRoles`, or an authority slot. |
| `when` | Fact conditions that must hold for the move to be offered and accepted. |
| `emits`, `outcomeEmits` | Events the move records, for every outcome or for one. Clocks start, stop and are met on events. |
| `effects` | What follows from the move, from the engine's list of effects. |
| `purpose` | What the move means to the engine's own screens, such as `respond`, `issue_order` or `close`. A form the engine owns, such as the records response form, runs the move with the matching purpose. |
| `requiresSwitch` | A switch from `switches` that the town turns on for each application type. All three shipped packs have one, for issuing at the counter without review. |
| `citation` | The statute the move follows. |

`outcomeLabels`, `letterText` and `publicText` word each outcome for staff, for letters and for the public parcel history. `lateEntry` and `reopens` let a timely act be entered after an outcome fired, and `operationOfLaw` makes a move fire on a clock, as [Decided by operation of law](#decided-by-operation-of-law) describes.

The reserved actors are `operation_of_law`, `applicant`, `town_clerk`, `state_agency`, `official`, `court`, `third_party_reviewer`, `third_party_inspector` and `other_local_government`. The reserved events are `received`, `completed`, `issued` and `decided`, and the engine records others itself, such as `hearing_held`. An event of the pack's own is declared under `events` with a key and a label, as Maine and Kentucky do in `events.yaml`. A clock that starts on, is cancelled by or is met by an event that nothing emits fails with a message saying so.

The step types are `staff_action`, `completeness`, `body_vote`, `hearing`, `notice`, `transmittal`, `letter`, `service`, `payment`, `court_ruling`, `review_request`, `inspection_result`, `record_lapse`, `elect_version` and `party_binding`, with their parameters in `src/features/lifecycle/steps/params.ts`. The effects are in `src/features/lifecycle/effects/params.ts`. The further steps and effects are in `src/features/lifecycle/vocabulary`, in a folder for each area, such as `clockExtensions`, `refunds`, `fines` and `votes`. A parameter the step or effect does not know fails with its file and line, as an unknown key does anywhere else.

### Holds, links and disclosure

A hold kind, under `holdKinds`, is a hold one case places on another or on itself. It names the clock groups it pauses (declared under `clockGroups`), effects to run when it is placed and released, and whether a held case still admits appeals. With a `statusLabel`, a held case shows that label as its status. New Hampshire's `nh.appeal_suspension` is placed on an issued permit by the `suspend_parent` effect of an appeal's `file` move, and the permit then shows as "Suspended by appeal (RSA 676:6)". The roles `holds.appealSuspension` and `holds.enforcementSuspension` name the hold kinds that suspend a permit.

A link kind, under `linkKinds`, ties one case to another, `from` one case kind `to` another, with a `shape` that says what the link means. New Hampshire's `nh.appeal_of` links an appeal to the permit it appeals, `nh.order_of` an order to its enforcement case, and `nh.relies_on_variance` a permit to the variance it depends on.

`disclosure` holds at most one rule for each case kind: a condition under which a case of that kind may be shown to the public, and the statute that says so. While the condition holds the case is public, and otherwise it is withheld. A choice staff record on the case comes before the rule.

### Areas

`areaKinds` divides a town's parcels into areas where different powers apply, such as land the town governs outside its limits. Each area kind lists the case kinds it takes, and optionally the classifications and authority slots. A case keeps the area its parcel was in on the day it was filed. An enforcement case cannot be opened on a parcel whose area does not take enforcement cases. A complaint about such a parcel is held for staff instead: it opens no case, appears only on the staff enforcement page, and can become a case once the parcel's area takes one.

### Lifecycle versions

A lifecycle changes the same way a rule does: add a new `version` under the same key and keep the old one. Open cases stay on the version they opened under. `lifecycleTransitions` on the new version maps each state of an older version to a state of the new one. `pnpm lifecycles:migrate --apply`, run from a source checkout, moves the cases on the older version across. It applies each transition once, and refuses one while a case sits in a state the map leaves out.

## Day counting and holidays

### The counting policy

`StatePack.counting` says how the state counts a period and what happens when the last day falls on a day the office is closed. Each field carries the citation that the counting description on a clock quotes.

```
export const XX_COUNTING: CountingPolicy = {
  dayCounting: { citation: 'Vellmora Calendar Act 2' },
  businessDays: { citation: 'Vellmora Calendar Act 3' },
  rollForward: { scope: 'every_after_period', citation: 'Vellmora Calendar Act 7' },
  beforeDirection: { move: 'earlier', citation: 'Vellmora Calendar Act 4' },
  shortPeriod: { underDays: 7, citation: 'Vellmora Calendar Act 5' },
}
```

A closed day is a Saturday, a Sunday, a holiday the office is closed for, or a closure the town has recorded. The fields:

| Field | Values | Effect |
| --- | --- | --- |
| `dayCounting` | a citation | Day and month periods exclude the start day and include the last day. |
| `businessDays` | a citation | A `business_days` length counts only open days and never moves after counting. |
| `rollForward.scope` | `none`, `after_filing_windows`, `every_after_period` | Which `after` periods that end on a closed day move to the next business day: none of them, only `filing_window` clocks, or every one. |
| `beforeDirection.move` | `stay`, `earlier`, `later` | What a `before` period that ends on a closed day does: keeps its date, moves to the business day before, or moves to the next business day. |
| `beforeDirection.recommendEarlier` | `true` or absent, only with `later` | The clock also carries a recommended date, the last open day before the computed day. The notice checklist shows it as **Recommended by** under the due date, and the counting line on the clock names it. The due date stays the legal cutoff, so a proof dated on it is on time. |
| `shortPeriod.underDays` | a number or `null` | A `days` length shorter than this counts only open days, like a business day period, and never moves. `null` means the state has no such rule. |
| `officeClosures.intermediate` | `skip` or `count`, or the field left out | What a town's one-off closure does inside a period. Left out or `skip`, it is skipped like a holiday. With `count`, it counts as an ordinary day and only moves a last day that lands on it. |

New Hampshire and Maine both use `after_filing_windows`, `stay` and no short period rule, with their own citations (RSA 21:35 for New Hampshire, M.R. Civ. P. 6(a) and 1 MRSA §71(12) for Maine). Kentucky, under KRS 446.030, uses `every_after_period`, `later` with `recommendEarlier`, a short period under 7 days and `officeClosures: { intermediate: 'count' }`. The Vellmora policy differs from New Hampshire and Maine on every field, so the tests reach each branch, and two variants cover the rest:

```
export const XX_RECOMMEND_EARLIER: { counting: CountingPolicy } = {
  counting: {
    ...XX_COUNTING,
    beforeDirection: { move: 'later', recommendEarlier: true, citation: 'Vellmora Calendar Act 9' },
  },
}

export const XX_CLOSURES_COUNT: { counting: CountingPolicy } = {
  counting: {
    ...XX_COUNTING,
    officeClosures: { intermediate: 'count', citation: 'Vellmora Calendar Act 8' },
  },
}
```

A clock rule may set `continuous: true` for a period that must run on every calendar day, such as a sign that stands for 14 consecutive days before a hearing. The clock counts each day, weekends and holidays included, never moves for a closed day and ignores the short period rule. The manifest refuses a continuous clock whose length is not a plain `days` length. `src/test/packs/xx/continuousLead.ts` makes the Vellmora variance notice lead continuous for the tests.

A clock rule may also set `closureRelief: false`. A town's closure then never moves it, which suits a court filing window, since the court is not the town office. Holidays and weekends still move it as the counting policy says. `computeDue` in `src/features/clocks/computeDue.ts` reads the policy, and `describeCounting` writes the sentence staff see on the clock.

### Holiday status

`StatePack.holidays(year)` returns the state's holidays for a year. Each has a `date`, a `name`, a `citation` and a `status`:

- `closed_by_law`: the law closes the office, and every town's calendar treats the day as closed.
- `office_may_close`: the law leaves closing to the office. The holiday also carries a `key`, and the day is closed only in a town that chooses to observe it.
- `legal_holiday`: the law makes the day a legal holiday for counting whether or not the office opens. It carries a `key`. Deadline arithmetic skips and rolls over it in every town, but it closes inspection booking only where the town ticks **Closed for inspection booking** beside it on the **State law** page.

```
{
  date: `${String(year)}-10-14` as CivilDate,
  name: 'Lantern Day',
  citation: 'Vellmora Calendar Act 6',
  status: 'office_may_close',
  key: 'lantern_day',
}
```

`packs/nh/holidays.ts` exports `nhLegalHolidays(year)`, the legal holidays of RSA 288:1, a holiday on a Sunday observed on the Monday after it under RSA 288:2, and biennial election day in even years. An optional map overrides Thanksgiving for a given year. Maine's `meLegalHolidays(year)` lists the holidays of 4 MRSA §1051, with the same Sunday rule, and names Thanksgiving as a Chiban assumption because the statute gives no date for it. Both packs mark every holiday `closed_by_law` in `code.ts`. Kentucky's `kyLegalHolidays(year)` lists the holidays of KRS 2.110, each `legal_holiday`, with no observed-day rule, because the statute has none.

A pack that has any `legal_holiday` also gets a section in **Settings**, **Office closures** for legal holidays the town adds, such as a day of thanksgiving a governor proclaims. Each is a date, a reason and whether it closes inspection booking. It counts for deadlines like a holiday from the pack, and it is stored with the other closures, not in the pack.

### Office closures are town data

A town records its own closures under **Settings**, **Office closures**, which anyone who can edit the town's settings may change. There are two kinds:

- A one-off closure: a date and a reason, such as a snow day. It can be recorded after the day has passed.
- An observed holiday: the town chooses to close on an `office_may_close` holiday from the pack, by its key. Settings offers every `office_may_close` holiday in this year's and next year's calendars that has not passed, so a holiday the pack lists only in some years, such as one tied to an election, can be observed in the year before it falls.

Closures are stored in the `office_closures` table with the date each was added and, once taken off, the date it was removed. They are not part of the pack. The **State law** page lists an observed holiday with its citation and "observed by the town".

The town's calendar combines the pack's holidays with these records. Deadline arithmetic uses it, and so does inspection booking, so a closed day takes no new bookings, apart from a `legal_holiday` the town has not marked closed for booking. Bookings already made stay. Under a counting policy with `officeClosures.intermediate: 'count'`, a one-off closure is not skipped inside a period and only moves a last day that lands on it.

Adding a closure, or observing a holiday, moves open deadlines that it affects to a later date, never an earlier one. Running and overdue `after` clocks are recomputed, except clocks tied to a board's meeting date. Stored records request, order answer, cure and court step dates move too, and so do the items on a notices on receipt checklist whose lead clock moved, including the town's own bulletin board and website postings that share a moved public notice's date. Dates that are computed when shown, such as appeal windows and notice lead dates, use the calendar as it stood when their period started, plus any closure added since. Removing a closure, or no longer observing a holiday, never moves a date back: it counts only for periods that start after the removal. A closure removed on the day it was added still extends periods that started on or before that day. Before-direction dates already stored on notice items are not rewritten.

## Decided by operation of law

Some laws decide an application when a body fails to act in time. The application's lifecycle carries that outcome. The deadline clock has the consequence `{ kind: 'lifecycle_outcome', text }`, where `text` is the sentence staff and the applicant read about what happens when the date passes. The lifecycle then needs exactly one transition whose `operationOfLaw.clock` names that clock, with `operation_of_law` as its only actor. The manifest refuses a `lifecycle_outcome` clock that no such transition names, and an `operationOfLaw` transition whose clock has any other consequence.

The daily job fires that transition once the clock is past due and the case is still in one of the transition's `from` states. Its `operationOfLaw` sets:

| Field | Values | Meaning |
| --- | --- | --- |
| `trigger` | `on_elapse`, `on_request_after_elapse`, `on_finality` | `on_elapse` fires when the due date passes. `on_request_after_elapse` waits until staff record a certified request made after the due date. `on_finality` makes an earlier result final, such as a planning body's recommendation, and needs a `select`. |
| `select` | a list of `{ when, outcome, text? }` | Picks the outcome from the case's facts, first match wins. A branch with `outcome: null` fires nothing, and its `text` tells staff why, so the case keeps waiting for someone to act. |
| `effectiveOn` | `original_due`, `adjusted_due`, `fired_on`, `request_on`, `clock_start` | The date the outcome counts from, for appeal windows and later clocks. `original_due` is the last day before any roll for a weekend or holiday. `clock_start` is the day the clock started. |

Maine's 30-day building permit decision works this way. Its clock, `me.bp.decision`, is met by `decision_notice_sent`, and the building permit lifecycle's `refused_by_silence` transition fires `on_elapse` and moves the case to its refused state.

New Hampshire's Planning Board decision deadline uses `on_request_after_elapse`, for the selectmen's certification of approval under RSA 676:4 I(c). Its lifecycle has a `request_certification` move, a `review_request` step that names the clock, on which staff record when the request was made and whether it is `pending`, `certified` or `refused`. Only a certified request fires `deemed_approval`, which counts from the day of the request (`effectiveOn: 'request_on'`). A refused request is kept and nothing fires.

A clock with `satisfiedBy: ['decision_notice_sent']` is met only when staff record a written decision notice for the application, with a mailing date and the notice document. A notice can be recorded once the application has a decision. A notice on file stops the clock from firing. The staff application page shows when the notice is due. Once the application has a decision and that date has passed without a notice, it says the notice was due and is not recorded.

In Kentucky's map amendment lifecycle, the 90-day legislative body clock fires `recommendation_final`. That transition reads which recommendation the commission made and moves the case to "Final by operation of law" or "Disapproval final by operation of law", dated the 90th day even when the last day to act moved to a Monday. A tie the commission did not break, or a case sent on without a recommendation, selects no outcome. Its 21-day window to ask the legislative body for review fires `commission_final`, dated the commission's vote.

A timely act entered after the outcome fired replaces it. Mark the late transition `lateEntry` and `reopens`, and give it a `supersede` effect that names the by-law transition, plus `reverse_fees` leaving `decided` when an approval fee may have been charged. Kentucky's `final_action_late` and `request_review_late` work this way. The earliest date a `lateEntry` move accepts is that of the latest move a person recorded, which skips the fired outcome, so a vote held before the outcome fired can still be entered. The engine refuses the supersede while a court challenge against the fired outcome is open, and when the approval fee was paid or a payment is pending, so staff settle the fee by hand first.

## Local options and town facts

A local option is a choice the state's law leaves to the town, usually by ordinance. The pack declares each one in `localOptions`, and Settings shows them as one section, titled and described by `labels.localOptions`. This is the Vellmora declaration:

```
export const XX_LOCAL_OPTIONS: LocalOptionsDeclaration = {
  options: [
    {
      kind: 'on_off',
      key: 'xx.permits_issued',
      label: 'The town issues Vellmora building permits',
      citation: { label: 'Vellmora Permit Act 2', url: 'https://laws.example/vellmora/permit-act' },
      default: true,
      gates: { classifications: ['xx.building_permit'], provisionKinds: [] },
    },
    {
      kind: 'choice',
      key: 'xx.code',
      label: 'Vellmora code the town enforces',
      citation: { label: 'Vellmora Permit Act 3', url: 'https://laws.example/vellmora/permit-act' },
      choices: [
        { key: 'xx.code.a', label: 'Vellmora Code A' },
        { key: 'xx.code.b', label: 'Vellmora Code B' },
      ],
      none: { label: 'No Vellmora code' },
      default: 'xx.code.a',
      gates: { classifications: [], provisionKinds: ['building_code'] },
    },
  ],
  townFacts: [{ key: 'xx.households', label: 'Households' }],
  constraints: [
    {
      fact: 'xx.households',
      above: 4000,
      option: 'xx.code',
      mustBe: 'xx.code.b',
      refusal: 'towns over 4000 households must enforce Vellmora Code B',
    },
  ],
}
```

### Options

An option is `on_off`, with a boolean `default`, or `choice`, with a list of `choices`, a `none` entry, which is `{ label }` or `null`, and a `default` that is one of the choice keys or `null`. A choice option with `none` lets the town pick nothing, shown with the `none` label. Settings offers a choice option as a list when there is something to pick between: two or more choices, or one choice with a `none` entry and a `null` default, which a town adopts by picking the choice. Any other choice option shows as a fixed value, as New Hampshire's one state code, with `state_code` as its default, does. The manifest refuses a choice option with no choices and no `none`, a `null` default without `none`, and a default that is not one of its choices.

Each option has a `citation`, a label and a URL or `null`, which Settings shows under the option. `help` is an optional paragraph shown under the option. `requires` is a condition on another option, `{ option, is }` or `{ option, in }`. Publishing the option on while the condition does not hold is refused with "turn on" and the other option's label. The Vellmora citation options use it:

```
{
  kind: 'on_off',
  key: 'xx.code_board_zoning',
  label: 'The code board hears zoning citations',
  citation: { label: 'Vellmora Code Board Act 1', url: CODE_BOARD_ACT },
  default: false,
  gates: { classifications: [], provisionKinds: [] },
  requires: { option: 'xx.code_board', is: true },
  help: 'Whether the code board may hear zoning citations is unsettled in Vellmora.',
}
```

An option that opens or closes no classification and no provision kind declares both gate lists empty, as this one does. `historyLabel` is the shorter name the settings version history uses for the option, and defaults to `label`. New Hampshire and Maine use the same keys, `building_permits` and `building_code_choice`, with `'Permits enabled'` and `'Code choice'` as their history labels.

An option is open when an `on_off` option is on, or when a `choice` option has a choice rather than none. An option closes three things:

- `gates.classifications`: intake for these classifications. With the option closed, the portal and the counter stop offering application types of that classification. Other types stay open.
- `gates.provisionKinds`: the enforcement provision kinds the option controls. The only one is `building_code`. With it closed, enforcement cases opened after the town published the change can take no building code finding, and no building code order can be drafted or issued for them. A case opened before that version keeps its building code findings, drafting and issuing, so work already under way can finish. If the town publishes closed values several times in a row, the first of those versions is the one that counts. A pack where no code applies at all declares a choice option with no choices, a `none` entry and a `null` default.
- A gate rule's `appliesWhen`: a gate rule may carry `{ option, is }` for an on/off option or `{ option, in }` with choice keys for a choice option. The gate then applies only to applications whose captured values meet the condition. New Hampshire's code edition gate has `appliesWhen: { option: 'building_code_choice', in: ['state_code'] }`. The manifest checks that the option exists, that `is` goes with an on/off option and `in` with a choice option, and that each value in `in` is one of its choices.

Every application captures the town's option values when it is submitted, in `applications.applicability`, before the gates on `submitted` run, so a gate with `appliesWhen` sees the values the town published. Later changes reach new intake only. An application submitted before a value was captured counts as having the option's default.

Options also switch clocks and notices on an application, read from the same captured values:

- A clock fact `{ fact: 'localOption', option, is }` or `{ fact: 'localOption', option, in }` can stand in a clock's `onlyWhen`, a conditional `cancelledBy` or a length case. `is` takes a boolean for an on/off option or a choice key for a choice option, and the fact needs exactly one of `is` and `in`. Vellmora's `xx.opt.clock` runs only under Code B: `onlyWhen: { fact: 'localOption', option: 'xx.code', in: ['xx.code.b'] }`.
- A notice requirement's `appliesWhen` takes the same condition as a gate's, and the notice is required only when it holds. Vellmora's `xx.opt.notice` has `appliesWhen: { option: 'xx.permits_issued', is: true }`.

The manifest checks both against the declared options, as it does for gates.

### Town facts and constraints

A town fact is a number the town enters beside its options, such as Maine's `residents`, a whole number up to 10,000,000 or blank. It has a `key`, a `label` and an optional `historyLabel`.

A constraint ties an option to a fact. When the town's fact is above `above`, the option must have the value `mustBe`, and publishing anything else is refused with the `refusal` text. Maine requires the Maine Uniform Building and Energy Code in a town over 4,000 residents (10 MRSA §9724). The manifest checks that the fact and option exist, that `mustBe` is `true` or `false` for an on/off option, and that it names one of the choices for a choice option.

## Determinations

A determination is a question staff answer on an application before something can happen, such as whether a project has regional impact or lies inside a wetland buffer. The pack declares each one, and the engine stores the answer in one table, `determination_answers`, with who recorded it and when.

```
{
  key: 'xx.wetland_buffer',
  label: 'Wetland buffer',
  recordPrompt: 'Record the wetland buffer determination',
  recordedMessage: 'Wetland buffer determination recorded.',
  missingText: 'The wetland buffer determination has not been recorded.',
  activityPhrase: 'Recorded the wetland buffer determination',
  citation: { label: 'Vellmora Land Act 14', url: 'https://laws.example/vellmora/land-act' },
  answers: [
    {
      key: 'inside',
      label: 'Inside the wetland buffer',
      recordedText: 'The parcel is inside the wetland buffer.',
      satisfies: true,
      requires: null,
    },
    {
      key: 'outside',
      label: 'Outside the wetland buffer',
      recordedText: 'The parcel is outside the wetland buffer.',
      satisfies: false,
      requires: null,
    },
  ],
}
```

The key is the pack prefix, one dot and a name in lower case letters, digits and underscores, such as `xx.wetland_buffer`. An answer key is lower case letters, digits and underscores with no dot, starting with a letter. Both are at most 100 characters. The text fields are the words staff see: `recordPrompt` opens the form, or is `null` to show the form without one. `recordedMessage` confirms the answer. `missingText` is shown where a step waits on the answer, and `activityPhrase` is the line in the application's activity.

### Answers

A determination has at least two answers with unique keys, and at least one must have `satisfies: true`. An answer that satisfies the determination makes its condition hold. `recordedText` is what the application shows once the answer is recorded.

`requires` asks for something more with the answer:

| Value | What staff must give |
| --- | --- |
| `null` | Nothing more. |
| `reason` | A reason of at least 10 characters. |
| `reason_unless_suggested` | A reason, unless the map's suggestion agrees with the answer. Only the determination of the pack's `proximityNotice` rule has a map suggestion. On any other determination it works as `reason`. |
| `supplier` | The water supplier to notify, chosen from the suppliers in the town's notice contacts. |
| `reference` | A reference, such as the earlier determination's number or a state approval number. |

The determination named by `roles.determinations.regionalImpact` runs New Hampshire's regional impact workflow, with its own forms. It must have exactly three answers: `yes`, which satisfies and requires nothing, `no`, which does not satisfy and requires nothing, and `previously_determined`, which does not satisfy and requires a `reference`. Any other determination may also have a `reference` answer, and the generic form then asks for the reference with that answer, as Vellmora's `xx.state_review` does for a state plan approval. Every other determination uses the generic form on the application: on the board panel for a board application, beside the notices on receipt when one of those names it, and otherwise in a Determinations panel of its own, as on a permit with no board.

### Where a determination is named

A determination becomes a condition wherever the pack names its key:

- a notice requirement's `onlyWhen`, so the notice goes out only when the condition holds;
- a classification's `abutters.conditionalRoles`, as `{ role, when }`, so the recipient role is added only when the condition holds;
- a clock fact, `{ fact: 'determination', key, is }`, in a clock's `onlyWhen`, a conditional `cancelledBy` or a length case. New Hampshire's Planning Board decision deadline runs 95 days when `nh.regional_impact` holds and 65 otherwise. A clock starts with the answers recorded by then, and an answer missing at the start counts as not holding. Recording the answer later recomputes the application's running and overdue clocks that name it, so a length case takes effect on a clock already started. When that moves a notice lead clock, the unproved items on a prepared notices on receipt checklist that it leads, and the town's postings beside them, move to the new date; proved items keep theirs. `onlyWhen` is read when a clock would start and a conditional `cancelledBy` when its event happens, so recording an answer neither starts nor cancels a clock;
- a `proximity` rule's `determinationKey`;
- `roles.determinations.regionalImpact`.

The manifest refuses a key in any of these places that the pack does not declare. An application is asked only the determinations named by its classification's rules and recipients and by the clock rules the town binds to its application type. Until the answer is recorded, notices that depend on it cannot be prepared, the application page shows the `missingText` in place of the answer, and the meeting picker marks a meeting too soon to notice if either answer would put a notice's due date before today, so a longer lead on `is: false` counts as much as one on `is: true`.

## Recipient roles and agency recipients

A recipient role names who gets a notice. The engine knows a fixed list, in `ENGINE_RECIPIENT_ROLES` in `src/features/abutters/roles.ts`: `applicant`, `abutter_owner`, `condo_association_officer`, `mhp_owner`, `mhp_tenant`, `restriction_holder`, `sealed_professional`, `regional_planning_commission`, `affected_municipality`, `municipal_clerk`, `municipal_reviewing_authority`, `water_supplier`, `planning_body` and `governing_body`.

A state agency that receives notices is declared by the pack in `agencyRecipients`:

```
export const XX_AGENCY_RECIPIENTS: AgencyRecipient[] = [
  { key: 'water_office', label: 'Vellmora Water Office', shortLabel: 'Water Office' },
]
```

The key is lower case letters, digits and underscores with no dot, starting with a letter. It becomes a recipient role like the engine's own, and may not reuse an engine role. `label` is the role's name on the notice list, and `shortLabel` is used in running text, such as the notice contacts page and the determination activity. New Hampshire declares `nh_des` for the Department of Environmental Services. Maine declares `me_dep`. The notice contacts page gives a distance only when the pack's `proximityNotice` rule names the agency, as New Hampshire's "within 500 feet under NH DES rules" does. Without one, it says the agency's address is used on any notice that names the agency.

`scope` on an agency recipient is `'regional'` or `'local'`, and leaving it out means `'regional'`. A regional agency has its contact entered under the town's regional notice contacts. A `'local'` one is a local official, such as Kentucky's administrative official, and is grouped separately under **Local officials** with the line "Chiban sends notice to each of these whenever a notice names them."

The manifest refuses a role, in a classification's `abutters` or in a notice requirement's `recipients.roles`, that is neither an engine role nor a declared agency. A `proximity` rule's `recipientRole` must be a declared agency:

```yaml
- kind: proximity
  key: nh.pb.des_500ft
  version: 1
  label: Notice to NH DES within 500 feet of a lake, pond, river or stream
  citation:
    label: RSA 676:4 I(d)(2)
    url: https://gc.nh.gov/rsa/html/LXIV/676/676-4.htm
  distanceFt: 500
  layer: water
  recipientRole: nh_des
  determinationKey: nh.des_proximity
  overridePolicy:
    policy: fixed
```

An agency's address is town data, entered under the agency's key in the `agencies` part of the town's notice contacts. The pack's recipient resolver adds the agency to a notice list when the classification asks for its role and the determination it waits on holds, and reports a missing answer or address through the resolver's `incomplete` list. The fictional pack's resolver in `src/test/packs/xx/resolver.ts` shows the pattern.

Other engine roles work the same way through helpers a resolver can call. `resolveMunicipalOffices` and `resolveWaterSupplier` in `src/features/abutters/municipalOffices.ts` add the clerk, reviewing authority and water supplier from the town's notice contacts. `resolveTownParties` in `src/features/abutters/townParties.ts` adds `planning_body` and `governing_body`, named by the planning board's display name and `labels.governingBody`, at the town office mailing address. Maine's Board of Appeals classifications list both town parties, for the hearing notice 30-A MRSA §4353(3) requires.

## Board types

The pack declares the town boards its law knows in `boardTypes`:

```
{
  key: 'review_panel',
  function: 'appeals',
  article: 'a',
  label: 'Vellmora Review Panel',
  defaultShortName: 'Review Panel',
  shortLabel: 'Review Panel',
  abbreviation: 'Review Panel',
  description: 'Fictional.',
}
```

The `key` is lower case letters, digits and underscores with no dot, starting with a letter, and is what `boards.kind` stores. A classification's `boardKind`, a decision delivery rule's `boardTypes`, a `finalReviewBoard` clock fact and a meeting-bound clock length name board types by key, and the manifest refuses one that is not declared. An appeal route's `finalReviewBoard` names a board type key too.

`function` is one of the engine's five, and the engine branches on it, never on a board key. The behaviour of each is in `src/features/boards/boardFunctions.ts`:

| Function | What a board of this function does |
| --- | --- |
| `planning` | Decides applications and holds hearings, has a filing lead time, and votes to accept an application before its hearing. |
| `appeals` | Decides applications, holds hearings and hears appeals of administrative decisions. Its notices are published by default. |
| `advisory` | Neither decides applications nor holds hearings. A town may have several. |
| `legislative` | Takes final action on applications whose classification names it in `legislativeBoardKind`. It has no filing lead or acceptance step, hears no appeals and keeps no meetings, members, agendas or minutes in Chiban. Any hearing it holds, and its vote, are recorded on the application. A town has one. |
| `enforcement` | Decides no applications and hears no application appeals. It keeps meetings and members and holds citation hearings. A town has one. |

`BoardBehaviour` has two flags for this: `keepsMeetings` is false only for `legislative`, and `holdsCitationHearings` is true only for `enforcement`. The engine reads the first wherever it lists the boards that keep meetings, and the second to find the board that hears citations.

A pack may declare at most one board type with the `planning` function and one with `appeals`, and a town may have only one active board of each. A pack may declare no `appeals` board type. A new installation starts with a planning board and an appeals board, and when migrations finish, the migration command moves each onto the pack's board type of the same function. An active board of a function the pack does not declare, such as the starting appeals board in a pack without one, is then archived when it has no meetings, packets, board reviews or members, and the audit log records the archive under the system job `migrate.sync_pack_boards`. One that has them stays active, and **Settings**, **Boards** shows it read-only with a note. Nothing else lists it: the engine's board lists, board settings, and the public meetings, hearing notices and decisions pages leave it out. A classification's `boardKind` cannot name an advisory or enforcement board, or a legislative one. New Hampshire's Planning Board is `planning_board` with `planning`, its Zoning Board of Adjustment is `zba` with `appeals`, and its commissions are `advisory`. Maine uses the same two keys for its Planning Board and Board of Appeals.

`label`, `defaultShortName`, `shortLabel` and `abbreviation` are the names the engine shows. `article` is `'a'` or `'an'`, the article that goes before the board's `shortLabel` in sentences such as "Result, for a Review Panel or appeal rehearing decision". The board application starters in `starters/boards` are the permit types each deciding board hears.

Vellmora's legislative body is a variant used by the map amendment tests:

```
{
  key: 'council',
  function: 'legislative',
  article: 'a',
  label: 'Vellmora Council',
  defaultShortName: 'Council',
  shortLabel: 'Council',
  abbreviation: 'Council',
  description: 'Fictional.',
}
```

A classification brings a legislative body in with two fields:

- `legislativeBoardKind` names a board type with the `legislative` function. `boardKind` stays the planning board, which recommends, and the legislative body takes final action.
- `acceptance` is `board_vote` or `staff`. Left out, a planning board votes to accept the application before its hearing. With `staff`, staff marking the application complete moves it to under review and starts the `application_completed` clocks, with no acceptance vote. The manifest refuses `staff` unless `boardKind` is a planning board.

## Labels and label forms

`StatePack.labels` holds the words and citations the engine shows on screen, so that no state's names are written into engine code.

| Label | What it holds | Vellmora's value |
| --- | --- | --- |
| `stateLicenseNumber` | The label for a state license number | `'Vellmora license number'` |
| `recordsLaw` | The short name of the public records law | `'Open Records'` |
| `recordsRequest` | What a request under it is called, as label forms | see below |
| `governingBody` | The town's elected body | `'town council'` |
| `rehearing` | The state's word for a rehearing | see below |
| `significantDecisionQuestion` | The significance question, or `null` | `null` |
| `significantDecisionHelp` | Help under that question, or `null` | `null` |
| `administrativeOfficials` | Titles of the officials whose decisions can be appealed, at least one | `['permit warden']` |
| `recordsRequestPrefix` | The prefix of a records request number. The packs use two to four capital letters, though no check enforces it | `'VR'` |
| `timeStatementDateLabel` | The label for the date in a records request time statement | `'Answer expected by'` |
| `citations` | `exerciseFloorAuthority` and `abutterListIssued` | `'Vellmora Land Act 12'` and a label with a `null` URL |
| `localOptions` | The title and description of the local options section in Settings | `'Local options'` |

A label used with a count or an article carries its forms. `recordsRequest` is a `LabelForms`, with `singular`, `plural` and `article`:

```
recordsRequest: {
  singular: 'Open Records inquiry',
  plural: 'Open Records inquiries',
  article: 'an',
},
```

The engine reads it through `withArticle`, `capitalisedWithArticle` and `countedLabel` in `src/features/packs/labelForms.ts`, which give "an Open Records inquiry", "An Open Records inquiry" and "Open Records inquiries". New Hampshire's forms are "Right-to-Know request" and "Right-to-Know requests" with `'a'`.

`rehearing` has its own shape, `{ noun, capitalised, article }`, and Vellmora's is `{ noun: 'appeal rehearing', capitalised: 'Appeal rehearing', article: 'an' }`. Maine's is `reconsideration`. Node kinds such as `rehearing_motion` are stored names and do not change. Board names carry their article on the board type, as described under [Board types](#board-types).

With two or more `administrativeOfficials`, the appeal wording lists them, as in "the permit warden, land keeper or another town official".

## Roles

The engine needs to know which of a pack's keys plays a part it has code for: which classification is the building permit, which clock is the building permit decision deadline, which record series a complaint photo is filed under. The manifest's `roles` object says so. It has six sections.

| Section | What a role names |
| --- | --- |
| `classifications` | A classification key, or a list of them, such as `buildingPermit` or `enforcement` |
| `rules` | A rule key, such as `buildingPermitDecision` or `appealSuspension` |
| `recordSeries` | A record series key, such as `complaintLog`, or a list, such as `publicParcelFiles` |
| `ruleGroups` | A list of rule key prefixes ending in a dot, or whole keys, such as `building: ['nh.bp.']` |
| `gates` | The key of a gate the engine defines but the pack names, such as `abutterListFresh` or `varianceRecorded` |
| `determinations` | The determination that runs the regional impact workflow, `regionalImpact` |

Rule roles for board steps are named by the function of the board, not by a state's board: `planningDecision`, `planningCompleteness`, `appealsDecision`, `appealsHearing`, `appealsExercise` and `adminAppealToBoard`. The 500-foot style agency notice is `proximityNotice`, which names a `proximity` rule.

`classifications.buildingPermit` is a list, so a state with more than one kind of building permit can name each. New Hampshire and Maine name one, and Kentucky names its commercial and single-family permits. Every classification in the list behaves as the building permit.

The follow-ups that start on final action have two rule roles. `restrictionCertificate` names the clock for filing a certificate of land use restriction, and `officialMapUpdate` the clock for showing an approved map amendment on the official zoning map. Each must be an `action_due` clock started by `final_action_taken`, cancelled by `final_action_taken` so a later final action restarts it, with a `none_stated` consequence, and its `satisfiedBy` must not list `decided`. Vellmora's are `xx.follow.certificate` and `xx.follow.map_update` in `src/test/packs/xx/followUps.ts`. Both can be `null`.

Roles that every state's permitting needs are required: the two public records response clocks and the record series for request letters, complaint photos and enforcement papers. Every other role can be `null`, or an empty list for a role that names a list. Most of them are features New Hampshire law has and another state may not, such as regional impact, the agency proximity notice, the appeals board exercise period, the abutter list age, the planning board filing lead time, the appeal suspension and the administrative appeal to the appeals board. A `null` role means the feature is absent: its gate is not registered, its panel, step or check does not appear, and no clock is looked for. The fictional pack sets most optional roles to `null`.

A pack for a state that issues no statewide building permit, or that leaves the building code to each town, can empty or null the building roles too: `buildingPermit`, `buildingPermitDecision` and `buildingCodeOrder`. With `buildingPermit` empty, no classification counts as the building permit, so the checks that depend on one are skipped. With `buildingPermitDecision` null, no decision deadline is started for a building permit. With `buildingCodeOrder` or `zoningOrder` null, staff can record findings but cannot draft an order for them (see [Enforcement without a statutory order](#enforcement-without-a-statutory-order)). Whether a case can take a building code finding at all is the town's choice, through a local option that gates `building_code`.

`determinations.regionalImpact` and the four regional impact rule roles, `regionalImpactGate`, `regionalImpactComment`, `regionalImpactDetermination` and `regionalImpactTransmittal`, go together. With `regionalImpact` null, all four must be null, and a board application goes to its hearing without a regional impact determination. The notice checklist then adds no regional recipients. With it set, `regionalImpactDetermination` must name a rule.

The manifest schema checks that every rule role names a rule in the pack, every classification role a classification, every record series role a series, and every rule group entry at least one rule. `enforcementPenalty` must name a `civil_penalty` rule, and `gates.abutterListFresh` needs `rules.abutterListAge`. A unit test, `roleConsumers.test.ts`, fails if a role is declared in `src/features/packs/schema/roles.ts` and no engine code outside `packs` and the tests reads it.

Roles do not rename anything. The stored keys stay as they are, because clocks, gate overrides and enforcement orders record them in the database. A few stored engine names still carry New Hampshire history: the proximity layer `water`, and the signer roles `planning_board_chair` and `zba_chair` in the town profile.

## Clock features

### Clock fields and start events

A clock rule may set `cancelledBy`, a start event. When that event happens on an application, a running or overdue clock of this rule is superseded with the reason `cancelled_by_event`, and the rules that start on the event begin. `cancelledBy` may also be `{ event, onlyWhen }`, which cancels only when the facts in `onlyWhen` hold at that event. A clock rule names what meets it with `satisfiedBy`. A list of event keys is met by the first of them recorded after the clock started. `{ allOf: [...] }` needs every event in the list and is met on the date of the last one. A decision deadline lists `['decided', 'issued']`, so recording the decision meets it, and so does issuing the permit directly.

Together they describe a deadline that depends on whether a hearing was held: the first clock runs from the application and is cancelled by `hearing_held`, and a second clock starts on `hearing_held`. The decision meets whichever of the two is live when the board decides.

These start events need a step that not every state has:

| Start event | Set when |
| --- | --- |
| `hearing_held` | Staff mark a hearing held, on the day it was held. |
| `final_written_approval` | Staff record the date of the final written approval on a decision whose classification has `recordingRequired`. |
| `cure_notice_sent` | Staff send a cure notice. |
| `project_final_approval` | A decision is declared the last municipal approval the project needs. |
| `final_action_taken` | An application reaches its final outcome, through a legislative action, a board, staff or fired outcome, dated with the legal final action date. It carries an `outcome` fact. |
| `review_hearing_scheduled` | A board hearing on a recurring permit review report is scheduled. A notice lead counts back from it. |
| `citation_issued` | Staff issue a citation. |
| `citation_hearing_scheduled` | A hearing on a contested citation is scheduled. A notice lead counts back from it. |
| `final_order_entered` | A citation's final order is entered. |

Other fields limit or extend what a clock does:

- `allowedAdjustments` lists the adjustment kinds staff may record, from `extension`, `waiver` and `statutory_exception`. Left out, every kind the rule allows is offered. `[]` forbids every kind, and **Adjust this clock** does not appear. The manifest refuses a list that leaves out `extension` on a clock whose extension is allowed, or `waiver` on a waivable clock. Vellmora's `xx.fixed.clock` sets `allowedAdjustments: []`.
- `waiverConsent: 'applicant_written'` makes a waiver need the applicant's written consent as a document filed on the application. It needs `waivable: true`.
- `recurrence: { every: { unit: 'months', value: 12 } }` starts the clock again after each recorded review, from the review date. It is allowed only on an `action_due` clock started by `permit_issued` whose consequence does not lapse or void. Vellmora's annual permit review, `xx.review.annual` in `src/test/packs/xx/permitReview.ts`, uses it, beside a notice lead that starts on `review_hearing_scheduled`.

`void_unless_recorded` is for an approval that lapses unless its certificate is recorded at the registry. It requires an `action_due` clock. The clock starts when staff record the final written approval, and recording on or before the due date meets it. After the due date the daily job lapses the clock. It does not change the application's state.

### Conditions on a clock

`onlyWhen` takes one fact condition or a list of them, and a list holds only when every condition holds. The facts are `classification`, `dwellingUnits`, `determination`, `decisionFiledLate`, `outcome`, `significantDecision`, `finalReviewBoard`, `restrictionImposed` and `localOption`. `{ fact: 'restrictionImposed', is: true }` holds when the classification's `landUseRestriction` says the outcome imposes a restriction. `localOption` is described under [Local options and town facts](#local-options-and-town-facts). `{ fact: 'significantDecision', is: true }` reads the answer to the significance question on the decision. `{ fact: 'finalReviewBoard', in: ['land_board'] }` reads the board type recorded when the project's last approval was declared.

```
onlyWhen: [
  { fact: 'outcome', in: ['denied'] },
  { fact: 'significantDecision', is: true },
],
```

A conditional `cancelledBy` uses the same conditions. Maine's 45-day Board of Appeals court window has `cancelledBy: { event: 'rehearing_vote', onlyWhen: { fact: 'outcome', in: ['rehearing_granted'] } }`, so a vote to reconsider ends it and a refusal leaves it running.

### Clocks met by an inspection or by completeness

`satisfiedBy: ['inspection_recorded']` is for a permit whose work must begin within a set time. The first inspection result recorded on the application meets the clock, whatever the result, and the permit then never lapses on it. Without an inspection the clock lapses the permit as any lapse clock does. Maine's `me.plumbing.validity` is a 24-month clock of this kind.

`satisfiedBy: ['application_completed', 'incomplete_notice_sent']` is for a review the official must finish within a set time of receipt. Marking the application complete meets the clock, and so does sending the applicant a notice that it is incomplete. The application page words the completeness step as meeting the completeness review date instead of starting a decision clock. Maine's `me.ssw.completeness` is a 14-day clock of this kind.

`onlyIfHearingScheduled: true` is for a hearing that must be held within a set time when the board chooses to hold one. The clock is created when a hearing is first scheduled, dated from the day the rule's start event was recorded, and met when the hearing is held. It is never created for an application decided without a hearing, and a rehearing never starts it. A hearing held before the application was accepted meets it as soon as it is created. A decision recorded while it is running supersedes it. Maine's `me.pb.hearing_window` uses it with a 30-day length.

The manifest refuses a clock met by `inspection_recorded` or `inspection_passed` that does not start on `permit_issued` or `issued`, a clock met by `application_completed` that does not start on `application_received` or `received`, and an `onlyIfHearingScheduled` clock that does not start on `application_accepted`.

### Town-set lengths in appeal windows and notice leads

A clock whose length is `fromSetting` is started with the town's value. Appeal window due dates, the administrative appeals list and the dates of notice leads read it too, through one helper, `resolvedLength` in `src/features/clocks/resolvedLength.ts`. It uses the town's published value of the setting, or the setting's default when the town has published none.

## Board features

### Classifications and boards

A classification ties an application type to the law that governs it. Each one has a key, a label, the rule keys that are mandatory for it, the `boardKind` that hears it or null, the `abutters` specification, the notice requirement keys, any required sub-steps, whether direct issue is allowed, the lifecycle it runs on, and a text on appeal rights. Every application type names its classification with the `classification` field, and the board follows from it. `StatePack.classificationKeys` lists every classification key the pack has.

Every application classification names its lifecycle, either with `lifecycleKey` or, where a town fact chooses between lifecycles, with `lifecycleBy`. The manifest refuses one that names neither, with "an application classification must name a lifecycle". An enforcement classification names no lifecycle, because every enforcement case runs on the pack's enforcement case lifecycle, as [Lifecycles](#lifecycles) describes. Required sub-steps must name states of the classification's own lifecycles.

`directIssueAllowed: false` keeps a town from issuing an application of the classification at the counter. A town turns counter issue on through the lifecycle's direct issue switch on the application type, and publishing a type that switches it on for a classification that does not allow it is refused.

The abutter specification names a strategy key and a resolver key, the recipient roles every notice goes to, and `conditionalRoles` added only when a determination holds. The strategy and resolver are code in `packs/nh/abutters`, not data. `abutters/params.yaml` holds the numbers that code uses, such as the 50-foot capture radius that RSA 672:3 sets. Its `tolerancesLabel` says that the other tolerances are Chiban's engineering choices.

`AbutterParams.captureRadiusFt` may be `null` for a state whose notice law has no street or stream projection, as Maine's is. Turning projection on is then refused, in the board settings and in the crossing tools, with "This state's notice law has no street or stream projection." A parcel picked up by the town buffer carries the reason `within_buffer`, which reads "Within 150 feet of the property" for a 150-foot buffer, and the map draws the buffer outline whenever the list has a buffer, whether or not projection is on.

Abutter parameters may also carry `townBuffer`, for a state where a town may widen the notice area by a distance:

```
townBuffer: { defaultFt: 100, maxFt: 300 }
```

`maxFt` is the most a town may set. When the law sets no maximum and the cap is Chiban's own, add `maxSetBy: 'chiban'`, and the refusal says Chiban sets the limit. Left out, `maxSetBy` is `'state_law'` and the refusal cites state law. `defaultFt` is what applies when the board has not set a distance, and may be `null` for no extra distance. A board then sets `abutters.bufferFt` in its board settings, and the settings are refused above `maxFt`. A pack that leaves `townBuffer` out counts abutters by adjacency alone, and a board setting for the distance is refused.

### Classifications with a legislative body

A classification with `legislativeBoardKind` names the board that takes final action after a planning body recommends, and gets a lifecycle through `lifecycleKey` that lays out the steps. Kentucky's map amendment lifecycle has the commission's recommendation as a `body_vote` with the outcomes `approved`, `approved_with_conditions` and `denied`, a separate `body_vote` that records a tie, a `forward` move (a `record_lapse` step) that sends the case on without a recommendation once the commission's deadline has passed, a `transmittal` to the legislative body, a `review_request` move, and the legislative body's own `body_vote`. Each move emits pack events, such as `ky.recommendation_made`, `ky.commission_tie_vote` and `ky.review_requested`, and clocks start, end or are met on those events. The legislative body's action emits `final_action_taken` with the outcome `approved`, `approved_with_conditions` or `denied`. Notice requirements with `stage: 'before_legislative_hearing'` are given for the legislative body's own hearing.

The classification can also set:

- `landUseRestriction` is `on_approval` or `on_conditions`, and says which outcomes impose a land use restriction. It feeds the `restrictionImposed` fact that a certificate follow-up's `onlyWhen` reads. With a `StatePack.restrictionFee`, which names the clerk's filing fee code, the completion fee code, the most the completion charge may be and a citation, staff are prompted to refund those fees when the proceeding ends without a restriction, and a fee schedule whose completion charge is above the maximum is refused.
- `determinationKeys` lists determinations that staff are asked on every application of the classification, whether or not a notice, recipient or clock needs the answer. Kentucky asks `ky.state_plan_review` on commercial building permits this way. The manifest refuses a key the pack does not declare. A classification without the field asks only what its notices, recipients and bound clocks name.
- `hearingHeldOnNoticedDate: true` means a hearing can be recorded as held only on the date it was noticed for. Recording a later date is refused, and staff move the hearing instead, which prepares new notice. Kentucky sets it on every classification with a noticed hearing, because KRS 100.212 notice is given for a stated date. Left out, a board may record a later date, as when it continues a hearing at the meeting.
- `certifyConditionalRecipients: true` means a recipient whose notice rule has an `onlyWhen` counts as required when staff certify that notice was given, if the current determinations make the rule apply. Kentucky sets it on conditional use, so an adjoining planning unit that a corrected determination adds must be on the notices before the hearing can be marked properly noticed. Left out, certification checks only the recipients of rules without `onlyWhen`.
- `hearingNoticeWithoutAbutters: true` lets a hearing be scheduled for a classification with `abutters: null` whose notice rules mail to no named role. Its notice set is prepared with no abutter list. Kentucky sets it on its plats, whose hearing is optional and mails to no one. Left out, scheduling a hearing needs an issued abutter list.
A bar on filing again after a denial belongs to the lifecycle. Give each transition that can record the denial a `resubmission_bar` effect, `{ type: 'resubmission_bar', outcomes, months, appliesWhen, citation }`. When a later application on the same parcel and lifecycle is received within `months` of such a move, and the move's outcome is one of `outcomes`, the later application's page warns that the earlier one was denied. Filing is not blocked. `appliesWhen` is optional and takes the same fact conditions as a transition's `when`, such as a local option, and the manifest refuses a local option the pack does not declare.

Vellmora's map amendment classification, in `src/test/packs/xx/mapAmendmentRules.ts`, sets `boardKind: 'land_board'`, `legislativeBoardKind: 'council'` and `acceptance: 'staff'`, and the moves of its lifecycle that can deny the amendment carry a 24-month `resubmission_bar`.

### Hearing optional and recording

A classification's `hearing` is `required` or `optional`, and defaults to `required`. When it is `optional`, a board may decide an application at a past meeting with no hearing, and the decision page offers "Record a decision without a hearing". Set `hearing: 'required'` explicitly on every classification in a pack that does not use the feature.

`recordingRequired: true` on a classification turns on the final written approval and the registry certificate on its decisions. It defaults to `false`.

### Notices due on receipt

A notice requirement's `stage` is `before_hearing` (the default) or `on_receipt`. A receipt notice is prepared when the application arrives, not when a hearing is scheduled. Its lead clock must count `after` from `application_received`, or the manifest refuses the pack. Staff prepare the set from a panel on the application, and the lead clock is met when every item is proved on time. The set remembers the abutter list it came from. When a different list is issued later, for example after staff change the municipalities or the water supplier, the panel says the notices are out of date and offers to prepare them again. The old set stays on the record with its proofs, the new set starts with none, and the lead clock runs again until the new set is proved.

A notice requirement's `onlyWhen` names a determination (see [Determinations](#determinations)). Maine's source water notice uses `onlyWhen: 'me.source_water'`, whose satisfying answer requires the water supplier to notify.

### Sign notices and notice windows

The `on_property_sign` channel is a sign posted on the property. Its only proof method is `sign_posting`, recorded like any other proof with its date. After the hearing is recorded held, staff confirm that the sign stood through the hearing, which is stored as `continuityAttestedOn` on the proof. Until then the checklist shows the sign as not confirmed standing through the hearing. Pair the channel with a `continuous` lead clock.

Other notice requirement fields:

- `earliestBefore: { unit: 'days', value }` makes a proof dated more than that many days before the hearing defective, for a law that sets a window, not only a last day. It needs the `before_hearing` stage and a value longer than the lead clock's.
- `proofMethods` limits the proof methods staff may choose, each one allowed for the channel, and `proofMethodLabels` renames them for the state, such as a certificate of mailing signed by a named officer.
- `requiresPropertyLocation: true` keeps the notices from being prepared until staff record the property's location for them.

Vellmora's map amendment notices in `src/test/packs/xx/mapAmendmentNotices.ts` use all of them:

```
notice('xx.ma.notice.publication', 'Published notice of the commission hearing', {
  channel: 'newspaper',
  recipients: { public: true },
  leadRuleKey: XX_MA_PUBLICATION_LEAD_KEY,
  earliestBefore: { unit: 'days', value: 21 },
  requiresPropertyLocation: true,
})
```

### Decision delivery

A `decision_delivery` rule makes the engine track who receives a board's decision, and how.

```
{
  kind: 'decision_delivery',
  key: 'xx.delivery',
  version: 1,
  label: 'Delivery of the decision',
  citation: { label: 'Vellmora Code 12.6', url: VELLMORA_12_6 },
  boardTypes: ['review_panel'],
  recipients: ['applicant', 'agent', 'governing_body'],
  methods: ['mail', 'hand'],
  dueRuleKey: 'xx.delivery.due',
  overridePolicy: { policy: 'fixed' },
}
```

`boardTypes` lists board type keys. `recipients` come from `applicant`, `agent`, `planning_body` and `governing_body`. `methods` are `mail` and `hand`. `dueRuleKey` names an `action_due` clock that starts on `board_vote`. The decision page lists each recipient with a method and a date. The clock is met when every recipient has a recorded delivery. A decision in an appeal chain gets its own group in the same list. Each decision starts its own due clock, keyed by its vote or decision date, even while an earlier decision's delivery clock is still running, and each group shows the due date of its own clock.

### Board steps that follow the pack's rules

The `filingLead` clock decides which meetings can accept an application. It counts back from the meeting date in its declared unit, so a `business_days` lead skips weekends, the pack's holidays and the town's closures, and a board's own lead time under **Settings**, **Board settings** is counted in the same unit. When a filing is too late, staff are told the first meeting that would accept it.

A completeness vote of not accepted closes the application as denied only when the `filingLead` role names a clock with the consequence `not_accepted_at_meeting`. Otherwise the application stays open, waiting for the missing material. The certification request form appears only where the lifecycle offers a `request_certification` move from the case's current state and the clock that move names is open, as described under [Decided by operation of law](#decided-by-operation-of-law).

### Variances and dependent permits

The role `gates.varianceRecorded` names a gate rule. A permit that relies on a variance whose certificate is not yet recorded, or whose recording window has lapsed, is blocked from issue by that gate. Staff link a permit to the variance it relies on from the application page, and the link is accepted only for a variance on the same parcel. Anyone who records board actions can take a wrong link off with "Remove this link" on the dependent application. The removal is audited, and the gate no longer waits on that variance. Leave the role `null` if the state has no such rule. The lot conditions then show "Approved, not valid until recorded" or "Void, not recorded in time" for the variance.

### Significant decisions

`significanceApplies: true` on a classification makes recording a decision require an answer to the question in `labels.significantDecisionQuestion`. Maine asks "Is this a significant land use decision (large buildings, more than 3 acres, or 10 or more lots)?". The answer is stored on the decision, and the form shows `labels.significantDecisionHelp` under the question, or nothing when that label is `null`. When `significantDecisionQuestion` is `null`, no classification is asked and no answer is stored. Other classifications are not asked.

A form question may set `significanceFact: true`, which shows its answer beside the significance question when staff record the decision. Maine sets it on the site plan questions about building footprint, floor area and disturbed acres, and on the subdivision lot count.

## Appeals

### Appeal routes

`AppealRoute.when` is a structure, not text:

```
{
  from: 'appeals_decision',
  when: { outcome: 'granted', finalReviewBoard: 'land_board', label: 'Approval, reviewed by the Land Board' },
  to: 'court_petition',
  windowRuleKey: 'xx.appeal.window',
  citation: { label: 'Vellmora Code 15.1', url: VELLMORA_15_1 },
}
```

Appeal node kinds are named by board function: `administrative_decision`, `planning_decision`, `appeals_decision`, `legislative_decision`, `board_appeal`, `rehearing_motion`, `rehearing_outcome` and `court_petition`. A legislative body's action, or a recommendation that became final by operation of law, is a `legislative_decision` node, and a recommendation made final when nobody asked for legislative review is a `planning_decision` node. Vellmora routes both to `court_petition` in `XX_MA_ROUTES`.

`outcome` (`granted` or `denied`) matches the outcome of the decision, or of a rehearing outcome's parent. `linkedComponent` matches when the decision is a component of a linked application. `finalReviewBoard` matches when the project's final review board is that board type. `significant` matches the decision's significance answer, or the answer on the decision a reconsideration started from. `originalOutcome` matches the outcome of the decision a reconsideration started from, not of the reconsideration vote. `label` is the route's name in the pack. When several routes match, the most specific one, the one with the most conditions set, wins. A route with `finalReviewBoard` also needs the project to have its final approval declared.

A project is final when staff tick "This is the last municipal approval the project needs" on an approving decision. A pack without a clock rule on `project_final_approval` never shows the checkbox. The declaration records the vote date and the board type on the project and starts the `project_final_approval` clocks of every application in it. A court petition on an approving decision whose window starts on that event is refused until the project is final. A second declaration is refused.

Maine gives its Planning Board decisions four court routes and four windows: approval and denial, each with and without significance. It uses `originalOutcome` so that a refused reconsideration of a Board of Appeals approval, on a project whose last approval was the Planning Board's, keeps the 30-day window the approval had.

When a court route leaves a reconsideration step and its window starts on `board_vote`, the window is dated from the vote on the original decision, not from the reconsideration. A route whose window starts on `rehearing_vote` is dated from the reconsideration vote.

`excludedClassifications` on a route lists classification keys the route does not serve. A decision of an excluded classification never offers the route, and a route without the field serves every classification. Kentucky excludes its commercial building, single-family building and electrical permits from the administrative appeal route to the Board of Adjustment. Each of the three carries its own appeal rights text, which sends the appeal to the local appeals board or the department (KRS 198B.070(3), (5)).

A form question's `fact` may be `'appealedDecisionDate'`, which marks the answer as the date the appeal window counts from. Maine tags the date of the decision on its administrative appeal form with it; Kentucky tags the date the applicant received notice of the official's action, because the Kentucky window counts from that notice.

`windowStartsFrom: 'appellant_notice_receipt'` on a route counts the appeal graph's timeliness from that tagged date instead of the date staff recorded for the decision. Kentucky's administrative appeal route to the Board of Adjustment sets it (KRS 100.261). A route without it counts from the recorded decision date.

`parentLifecycles` on a route lists the lifecycles of the case appealed from, and the route serves no other case. New Hampshire sends an appeal of a land use cease and desist order (`nh.zoning_order`) to the ZBA under RSA 676:5 I, and an appeal of a building code order (`nh.building_order`) to the building code board of appeals under RSA 155-A:3-d I. `findingKinds` on a route from a notice of violation lists finding kinds, and the route serves a notice whose findings are all of those kinds. A notice with mixed findings takes the route without `findingKinds`.

A route from a move (`from: { transitions }`) with a `windowRuleKey` refuses an appeal filed after that window, counted from the move's date. With `windowStartsFrom: 'appellant_notice_receipt'` it counts from the date the appellant received notice, when staff enter one. The opening move must then declare a `notice_received_on` date field, where that date is kept. Kentucky's zoning appeal of an issued building permit does this (KRS 100.261). When more than one route from a move serves a permit, the staff form asks which appeal it is. Where none serves, the form is not offered. Kentucky offers a building permit both the zoning appeal to the Board of Adjustment and the building code appeal to the local appeals board (KRS 198B.070(3)), and an electrical permit only the building code appeal.

## Enforcement features

### Enforcement without a statutory order

`roles.rules.zoningOrder` and `buildingCodeOrder` may be `null`. When the role a case's findings need is null, drafting an order is refused with `order_not_available`. The work plan and the case queue leave out the order step, and the case page says "This state has no statutory order for these findings. Send a notice of violation instead."

`roles.rules.enforcementPenalty` names a `civil_penalty` rule shown for a case whose penalty no order or cure rule supplies. The case uses the order's penalty first, then the cure rule's, then this role's.

### Cure notices and civil penalties

A `cure_notice` rule lets an enforcement case send a notice of violation with a time to cure it, in place of drafting an order straight away.

```
{
  kind: 'cure_notice',
  key: 'xx.cure',
  version: 1,
  label: 'Notice of violation with time to cure',
  citation: { label: 'Vellmora Code 14.2', url: VELLMORA_14_2 },
  occupant: 'if_applicable',
  method: 'certified_mail_return_receipt',
  cureRuleKey: 'xx.cure.period',
  penaltyRuleKey: 'xx.penalty.range',
  remedies: { developmentHold: true, civilAction: true },
  overridePolicy: { policy: 'fixed' },
}
```

`cureRuleKey` names an `action_due` clock that starts on `cure_notice_sent`. `penaltyRuleKey` names a `civil_penalty` rule, or is `null`. The case sends one notice per recipient, to the owner and, where there is one, the occupant, by certified mail. Staff record the date each return receipt came back. The notice names the findings it covers, and those findings can no longer be edited or withdrawn.

A `civil_penalty` rule has a `model`, `fixed_daily` (the default) or `range_daily`:

```
{
  kind: 'civil_penalty',
  model: 'range_daily',
  categories: [
    { key: 'general', label: 'General violation', minCentsPerDay: 10000, maxCentsPerDay: 250000 },
  ],
  aggravations: [
    { key: 'repeat', label: 'Repeat violation', maxCentsPerDay: 500000 },
    { key: 'gain', label: 'Economic benefit', maxMultipleOfBenefit: 2 },
  ],
}
```

The numbers are placeholders. Each aggravation sets exactly one of `maxCentsPerDay` and `maxMultipleOfBenefit`, and the manifest refuses one that sets both or neither. The engine shows the statutory range and says the court sets the amount. It computes no figure for a range rule, in the case's money section or in the counsel packet. On the cure path, accrual counts from the earliest return receipt, and until one is recorded the range shows with no start date. `accrual` may be `null` on a `range_daily` rule only. Such a range shows no accrual start, unless the cure path supplies one.

### Citations to an enforcement board

A `citation` rule lets a case issue a citation that an enforcement board hears if the person contests it. A pack has at most one, and it needs exactly one board type with the `enforcement` function. Vellmora's, in `src/test/packs/xx/citation.ts`:

```
{
  kind: 'citation',
  key: 'xx.enf.citation',
  version: 1,
  label: 'Code board citation',
  citation: { label: 'Vellmora Code Board Act 4', url: CODE_BOARD_ACT },
  offers: [
    {
      key: 'ordinance',
      label: 'Local ordinances',
      provisionKinds: ['other_local_ordinance'],
      when: [{ option: 'xx.code_board', is: true }],
    },
    {
      key: 'zoning',
      label: 'Zoning',
      provisionKinds: ['zoning_ordinance', 'permit_condition', 'approved_plan', 'board_decision'],
      when: [
        { option: 'xx.code_board', is: true },
        { option: 'xx.code_board_zoning', is: true },
      ],
    },
  ],
  responseRuleKey: 'xx.enf.citation_response',
  hearingNoticeRuleKey: 'xx.enf.citation_hearing_notice',
  appealRuleKey: 'xx.enf.citation_appeal',
  serviceMethods: ['personal', 'adult_on_premises', 'first_class_mail', 'posting'],
  civilOffenseCitation: { label: 'Vellmora Code Board Act 2', url: CODE_BOARD_ACT },
  texts: {
    waiver: 'Not paying or contesting in time waives the hearing and the appeal.',
    defaultOrder: 'The citation is a final order.',
    appealRights: 'You may appeal to the Vellmora court within 30 days.',
  },
  overridePolicy: { policy: 'fixed' },
}
```

`offers` decide what may be cited. Each names the finding provision kinds it covers and the local option conditions that must all hold, so the engine never knows the option keys. Kentucky's offers read its `code_enforcement_board` and `ceb_hears_zoning` options. The three rule keys name the clocks: an `action_due` response clock started by `citation_issued`, a `before` notice lead started by `citation_hearing_scheduled`, and a `filing_window` started by `final_order_entered`, each in plain days. The response clock may instead use the length `{ unit: 'days_or_business_days', value, businessDaysWhen }`, which counts business days when that local option condition holds at the moment the citation is issued, and calendar days otherwise. `serviceMethods` are the ways a citation may be served. `texts` are the waiver, default order and appeal sentences on the citation documents.

Amounts are not in the rule. Each town keeps a citation fine schedule under **Settings**, **Citation fine schedule**. An entry belongs to one of the rule's offers and has the ordinance section, a short description, either one fine or an uncontested fine with a contested maximum, and the dates it applies. Adding one asks the town to confirm that the ordinance section makes each violation a civil offense, and the confirmation cites `civilOffenseCitation`.

### Development holds and civil actions

When a cure notice rule has `remedies.developmentHold: true`, a case whose cure period has lapsed with the violation uncorrected may place a hold on the parcel. A hold blocks new applications and submissions on that parcel, which show a message instead. Staff can suspend or revoke the parcel's issued permits under the hold, and release it once no finding is open and no fine has a balance. Release reinstates the permits that the hold suspended. With `remedies.civilAction: true`, staff may record that a civil action was filed.

A hold cannot be placed, and a civil action cannot be recorded, while an appeal stays enforcement on the case under the pack's `stay_enforcement_on_appeal` effect.

A hold and an appeal can overlap on one permit. The permit stays suspended until both are done, and each suspends only once. An appeal of a permit the hold suspends can be recorded while the hold stands, and the application page offers the form for it. After the release, an appeal dated inside the hold is refused, so record such an appeal while the hold stands. When the appeal resolves with the permit upheld while the hold stands, the permit stays suspended, and the appeal's tolling of the permit's clocks is counted once for the whole suspended span. The hold's release cannot be dated before the resolution of an appeal that was resolved while the hold suspended one of its permits.

A permit can sit on two held parcels. Each hold may suspend it: the second records its action without changing the permit's state. Releasing one hold leaves the permit suspended while the other stands, and the permit goes back into force only when no hold and no suspending appeal is left. Its clocks are tolled once, from the first suspension to the last release.

## Permits, inspections and intake

### Plumbing inspectors

`classifications.plumbingInspectorOwns` lists the classification keys that belong to a plumbing inspector. For each, only a user with the `plumbing_inspector` staff role may issue, decide, correct or inspect, and the plumbing inspector may not act on any other classification. The same holds for the steps that need the issue capability on one application: the certificate of occupancy, the code edition, a renewal, the written decision notice, a license check and conditions. An appeal on an owned classification may be recorded and resolved by the plumbing inspector or by any other role that issues permits. On every other classification, only a role other than the plumbing inspector may record or resolve one. An empty list turns the feature off, and the role is then hidden from the role pages.

### Portal common jobs and the building office

`StatePack.portal` shapes the portal page where an applicant picks what to apply for. `commonJobs` lists the jobs shown first, each with a `key`, the prefix of the application type it opens, a `title` and a `description`. `officeClassifications` lists the classification keys grouped under the "Building office" heading, such as `['xx.building_permit', 'xx.trade_permit']`. Every key should be one of the pack's classifications, and every job's key should be the prefix of one of the pack's starters.

### Starter fields

An application type's `workflow.reviewRequired` may be `false`, for a permit the official decides without assigning a review first. When it is left out the review step is required. Every Maine staff permit starter sets it to `false`.

A fee line may carry `townSets: true`, which marks a line whose amount Chiban does not know and the town enters. Such a line charges nothing until the town sets an amount. A Vellmora line would read `{ code: 'application', label: 'Application fee', due: 'at_intake', expr: { op: 'flat', cents: 0 }, townSets: true }`.

An inspection checklist may carry `provenance`, a short sentence saying where the checklist came from, shown with it so the town knows to review it, such as `'Written by Chiban as a start. The town can change it.'`.

### License trades

The license trades include `manufacturedHousing`, which Maine's license types use for manufactured housing installers and mechanics.

A license rule's `gateAcceptedLicenses` lists the license type labels that satisfy the issuance gate. A recorded license of any other type does not, even when it is active. Kentucky accepts only `Electrical contractor` for its electrical permit, so an individual electrician's license alone does not pass (KRS 227.480(2)). A rule without the field accepts any active license.

`counterHonoursLicenseExemption: true` on a classification lets the counter issue a permit without a license when the application's answers claim an exemption the regular issuance gate accepts, such as Kentucky's homeowner exemption. Left out, the counter asks for a license for every trade permit, as before.

## Records

### Record series

A record series is a class of record with a retention rule. Each has a key, a version, a label, a citation with a URL, a `retention`, and a `preservation` of `pdfa` or `original`. Retention is `permanent`, a `duration` in years, or an `event` list with years added, where the events come from a fixed list. A series can point to others for the outcomes withdrawn, denied or expired.

These events are written by the system when their cause happens:

| Event | Written when |
| --- | --- |
| `permit_expired` | A lapse clock started on `permit_issued` lapses |
| `occupancy_certificate_issued` | A certificate of occupancy is issued |
| `final_inspection_passed` | The final inspection passes |
| `case_closed` | An enforcement case closes |
| `request_completed` | A records request is closed or withdrawn |

Each is written once per application, case or request, and only when the active pack has a record series that starts from it. The retention page describes each as "Starts when" followed by the event in words, such as "the permit expires".

`recordSeriesDefaults` maps a classification key, or an application type prefix, to the series its records are filed under.

A code edition may carry `classifications`, a list of the classification keys it governs. An edition without one governs every classification. Kentucky scopes its building code to the commercial permit and its residential code to the single-family permit this way. The manifest refuses a key the pack does not declare.

### Public records requests

`rtkExemptions.yaml` lists the statutory exemptions a custodian may cite when withholding a record: a key such as `nh.rtk.91a5.<paragraph>`, the paragraph, a label and a citation. Maine's list cites each paragraph of 1 MRSA §402(3). A further key, `other_law`, covers an exemption found in another statute. The records screens and the response letter read this list. The deadlines for answering a request are ordinary clock rules in `rules/rightToKnow.yaml`. A state whose law sets no fixed time for the first response gives that clock the length `{ unit: none }`, which may name a town setting as its target. Staff then see "No fixed date" with the town's target, and the receipt the requester gets promises no date.

`StatePack.recordsRequests.acknowledgement: true` lets staff answer a new request with **Acknowledge receipt of the request**, with an optional question asking the requester to clarify. The acknowledgement meets the `rtkResponse` clock, and the request stays open with the status Responded, so the time estimate and the full response can still be recorded. When the field is `false`, the form does not offer it and the server refuses it.

`recordsRequests.residency` is a `ResidencyRule` or `null`. It lists the categories of requester the law opens records to, each with a `key`, a `label`, a `citation` and `inStatement`, which records whether the law lists the category among those a residency statement names, and the rule's own `citation`. With a rule, **Settings**, **Records requests** offers the town a setting to require a residency statement on the online request form. When the town requires it, a request with no statement, or none of the listed ones, can be denied at the request level with the reason `not_a_resident`, citing the rule, without a withholding row. Vellmora's is `XX_RESIDENCY_RULE` in `src/test/packs/xx/residency.ts`:

```
{
  citation: 'Vellmora Records Act 8',
  categories: [
    { key: 'resident', label: 'A resident of Vellmora', citation: 'Vellmora Records Act 8(1)', inStatement: true },
    { key: 'news_gathering', label: 'A news-gathering organization', citation: 'Vellmora Records Act 8(2)', inStatement: false },
  ],
}
```

`recordsRequests.delayInspection` is `{ citation }` or `null`. With a citation, a time statement that delays the records must also give the place and time they can be inspected.

## Starters

A starter is a complete application type in one object: the application type, its form, fee schedule, condition library, inspection checklists and letter templates. `files.starters` in `pack.yaml` lists the starter files, and each starter has an `id` and an integer `version`. A town adopts a starter from **Settings**, **Starter templates**, which copies each member into the town's own configuration. Nothing is shared afterward, so changing a starter reaches a town only when its administrator accepts the update. The generator checks every starter against the schemas for each of its parts with the pack it is generating active, so a starter is judged by its own pack's classifications and boards. `starters/starters.test.ts` checks every starter against the pack's rules as well.

## Spatial reference, docs folder and parcel IDs

`StatePack.spatial` names the projected coordinate system the state's parcel work uses: `projectedSrid`, the EPSG number, and a `label`. Abutter distances, in feet, are measured in this system, so it must be one whose unit is the US survey foot, such as `{ projectedSrid: 3437, label: 'NAD83 / New Hampshire (ftUS)' }`. Maine's is `{ projectedSrid: 26847, label: 'NAD83 / Maine East (ftUS)' }`, used for parcels anywhere in the state.

`StatePack.docsSlug` is the folder name the generated state pages are written to. The generator puts them in `docs-site/docs/state-packs/<docsSlug>/_generated`, so a pack with `docsSlug: 'vellmora'` produces its pages next to the New Hampshire ones and does not overwrite them.

New Hampshire's `parcelIdFormats.yaml` lists two formats, `cama15`, the 15-digit CAMA number, and `gis12`, the 12-digit map-lot ID that is shown on screen. A format has a key, a label, a kind, a width, whether it is the display one and an example. The kind is `digits`, with a whole-number `width`, or `free_text`, with `width: null`. Maine's one format is `{ key: map_lot, label: Map and lot, kind: free_text, width: null, isDisplay: true, example: R04-012 }`. When migrations finish, the migration command installs the active pack's formats if none of them is in the database yet, which is the case on a fresh install or after a switch to another pack. It also removes the two New Hampshire defaults, `cama15` and `gis12`, when the active pack does not list them and nothing uses them. Once any of the pack's formats is in the database, the command adds nothing, so a format a town deleted stays deleted. A town edits its formats under **Settings**, **Parcel ID formats**.

## The shared pack suite

`src/test/packSuite` runs one set of lifecycle scenarios against every pack in `SUITE_PACKS` and pins each result as a text file. A pack writes no tests of its own for it. It supplies a scenario fixture and an entry in each of the suite's per-pack maps.

### The scenario fixture

The fixture is a `PackScenarios` object, declared in `src/features/packs/schema/scenarios.ts`, that says which of the pack's types, values, dates and boards to use. New Hampshire's is in `packs/nh/scenarios`, Maine's in `packs/me/scenarios`, and Vellmora's in `src/test/packs/xx/scenarios.ts`. Pack indexes do not import them.

| Field | What it supplies |
| --- | --- |
| `packId` | The pack's id. |
| `world.buildingType` | The classification and rule bindings of the suite's own `BP` building permit type. |
| `world.boardClassificationKey` | The classification of the suite's own `VAR` board type. |
| `world.meetingDates` | The dates of the board meetings the suite creates. |
| `world.configs` | Settings to publish first, each as `{ kind, key, body }`, such as Maine's notice contacts. |
| `world.townName`, `world.boardNames` | A fictional town name, and a name and short name for each board type the suite uses. |
| `types` | Application types to install, from a starter by `starterId` or from a `body`. New Hampshire installs its own `BP` and `VAR` from its starters. |
| `intake` | A type, form values and start dates for the intake scenario. |
| `notices` | Board cases: a type, a received date, values, determination answers, the recipients on the list, an acceptance meeting or `null`, and the hearing. |
| `decisions` | A board case with its outcome, significance answer, whether it is the last municipal approval, and the decision filing date. |
| `permit` | A permit type, values, received date and decision date. |
| `runOut` | Clocks to run out unanswered: the type, the state the application is in, the start event and date, determination answers, decision facts and, where a clock depends on one, the local option values. |
| `windowsShownBy` | Clock rule keys whose windows the decision and permit scenarios show. |
| `enforcement` | Cases by provision kind, with an order, with or without a judgment, a cure notice rule, or a citation that ends in a default order or is upheld after a hearing, and the dates to read the work plan on. |
| `records` | The dates for two records requests, a response and a stated time, and the inspection place and time for a pack with `delayInspection`. |

From the fixture alone, the suite pins intake, notices, decisions, the permit, run-out deadlines, enforcement and records requests. It also pins due dates for action, filing window and notice lead periods that end on the weekends and holidays of a probe year, and the labels on the main staff and portal screens.

`src/test/packSuite/fixtures.test.ts` checks every fixture without a database. Each classification, starter, type and rule a fixture names must exist in its pack. Every clock rule whose consequence is not `none_stated` must reach a scenario that pins it: a run-out case, a window shown by a decision or permit, an enforcement case or the records scenario.

### The per-pack maps

The other scenarios take their cases from maps in `src/test/packSuite`, keyed by the fixture's `packId`. `PER_PACK_MAPS` in `src/test/packSuite/perPackMaps.ts` lists them all. Every map must have an entry for every pack, or `NOT_APPLICABLE` where the scenario does not apply to the pack, as certification does not apply to Maine. A pack missing from a map fails `perPack.test.ts` in the unit project, and the scenario that reads the map fails with a message naming both, such as `CERTIFICATION_PLANS has no entry for pack vm. Add one, or NOT_APPLICABLE where the scenario does not apply to the pack.`

These maps hold scenario cases, and an entry may be `NOT_APPLICABLE`:

| Map | File | An entry holds |
| --- | --- | --- |
| `APPEAL_FILING_CASES` | `appealCases.ts` | Appeals filed on a fixture decision, step by step, with the appellant. |
| `RESOLVED_NOTICE_CASES` | `resolvedNoticeCases.ts` | Board cases whose recipients the pack's own resolver finds, with the text that must and must not appear. |
| `ENFORCEMENT_APPEAL_CASES` | `enforcementAppealCases.ts` | Enforcement orders appealed to the appeals board, with service, filing and resolution dates. |
| `LOCAL_OPTIONS` | `localOptionsCases.ts` | Local option values an application was filed under and changed to, and the Settings values to try publishing. |
| `CERTIFICATION_PLANS` | `certificationCases.ts` | The run-out case of an `on_request` clock and the certification requests to record on it. |
| `OPERATION_OF_LAW_PLANS` | `operationOfLawCases.ts` | The type, start event and date of an `automatic` clock, and the cases to run it out with and without a decision notice. |
| `HOLIDAY_PROBES` | `holidayProbes.ts` | A holiday and a year in which it falls on a weekday. |
| `INTAKE_BRANCHES` | `intakeBranchCases.ts` | Form values that pick each branch of a decision deadline whose length depends on the application. |
| `NOTICE_ACTIVITY` | `packExpectations.ts` | A notice case and the activity line its determination writes. |
| `MAP_AMENDMENT_PLANS` | `mapAmendmentCases.ts` | A map amendment run from filing through the commission hearing to an adopted case, a case made final by operation of law and a case forwarded without a recommendation. |

These maps hold text the pins must contain, and every pack needs a value. `NOT_APPLICABLE` is refused. Where a pack has nothing extra to check, its entry is an empty list or an empty object:

| Map | An entry holds |
| --- | --- |
| `RECORDS_TITLE` | The records request title on the labels pin, such as "Open Records inquiries". |
| `PENDING_COPY` | The completeness wording on the intake pin. |
| `RECORDS_MUST_SHOW` | Request numbers and the time statement label on the records pin. |
| `DUE_DATE_MUST_SHOW` | Lines the due date pins must contain. |
| `DECISION_MUST_SHOW` | Text each decision case's pin must contain, by case label. |
| `RUN_OUT_MUST_SHOW` | Text the run-out pins must contain. |
| `ENFORCEMENT_MUST_SHOW` | Text each enforcement case's pin must contain, by case label. |

All of the second group are in `packExpectations.ts`. `PENDING_SCENARIOS`, in `pendingScenarios.ts`, lists the scenarios a pack still in progress cannot run yet. Every pack needs an entry, and every shipped pack's entry is an empty list. A second suite entry that runs a variant of a pack, as `xx-operation-of-law` does for Vellmora, shares its pack's `packId` and so its map entries.

### Adding a pack to the suite

1. Write the pack's `PackScenarios` fixture in its `scenarios` folder.
2. Add `{ id, pack: packById(id), scenarios }` to `SUITE_PACKS` in `src/test/packSuite/suitePacks.ts`.
3. Add the row `[id, id, id]` to the list `fixtures.test.ts` expects. The test pins the suite id, manifest id and fixture `packId` of every suite entry.
4. Add an entry for the pack to every map in `PER_PACK_MAPS`. Run `pnpm vitest run --project unit src/test/packSuite/perPack.test.ts` to find any you missed.
5. Record the pins, read them, and commit them with the pack. Pins live in `src/test/packSuite/pins/<id>`, and a missing pin fails unless the run sets `PACK_SUITE_RECORD=1`:

```
PACK_SUITE_RECORD=1 pnpm vitest run --project unit src/test/packSuite
PACK_SUITE_RECORD=1 pnpm vitest run --project integration src/test/packSuite --maxWorkers=2
```

Without the setting, the same two commands check the pins. A pin changes only in a commit that says why, so an engine change that moves a New Hampshire or Maine date or wording shows up as a pin diff.

## Versioning

Versions exist at four levels. Adding to the manifest or the `StatePack` object, or changing the shape of a part, raises the contract version, which each pack's manifest carries as its `version`. The contract is at 0.19.0. Contract 0.11.0 added the counting policy and holiday status, the `by_operation_of_law` consequence, local options and town facts, determinations, agency recipients, board types, label forms, rule roles named by board function, and the scenario fixture. Contract 0.12.0 added the `legislative` and `enforcement` board functions, `legislativeBoardKind`, `acceptance`, `landUseRestriction` and `resubmissionBar` on a classification, the `recommendation_final` result and the `legislative_review_request` satisfier, the `legal_holiday` status, `recommendEarlier` and `officeClosures` in the counting policy, the `localOption` and `restrictionImposed` facts, `allowedAdjustments`, `waiverConsent`, `satisfiedByRecommendation`, `continuous`, `closureRelief` and `recurrence` on a clock, `appliesWhen`, `earliestBefore`, `proofMethods`, `proofMethodLabels`, `requiresPropertyLocation` and the `before_legislative_hearing` stage on a notice requirement, the `on_property_sign` channel, `help` and `requires` on an option, the `citation` rule kind, `reference` answers on any determination, `classifications` on a code edition, `buildingPermit` as a list, the `restrictionCertificate` and `officialMapUpdate` roles, and `restrictionFee`, `recordsRequests.residency` and `recordsRequests.delayInspection` on the `StatePack`. Contract 0.13.0 added lifecycles, lifecycle roles, pack events and switches on the manifest, `lifecycleKey` on a classification, any event key as a clock's start or cancelling event, `satisfiedBy` on a clock, and the `event`, `clock`, `eventDate`, `switch` and `atLeast` facts. Contract 0.14.0 added `holdKinds` and `linkKinds` on the manifest, `portalLabel` on a lifecycle state, `outcomeLabels`, `letterText`, `publicText` and `lateEntry` on a transition, `text` on an operation-of-law selector, `anchorEvent` and `letterText` on a clock, the `lifecycle_outcome` consequence, the `linked`, `hold`, `clockDeadline` and `clocksOpen` facts, the `record_lapse` step and the venue, body size, basis, extra field and threshold parameters of `body_vote`, and removed the `recommendation_final` result, the `legislative_review_request` satisfier and `satisfiedByRecommendation`, which lifecycles replace. Contract 0.15.0 added move purposes, `lifecycleBy` on a classification, scoped settings, workflow switches and the certified request date. It requires a lifecycle on every application classification and a classification on every application type, and removed `satisfiedByDecision`, `satisfiedByInspection` and `satisfiedByCompletion`, which `satisfiedBy` replaces, the `by_operation_of_law` consequence, which `lifecycle_outcome` replaces, `resubmissionBar` on a classification, which the `resubmission_bar` effect replaces, and `allowsDirectIssue` and the `final_action` closing rule on an application type. Contract 0.16.0 added clock groups, vesting kinds, the setting kinds that never vest, authority slots, ordering slots, area kinds and a default area on the manifest; the clock groups it pauses, effects on placement and release, whether appeals are admitted, a condition to place, release on an event or an elapsed clock, status labels and a citation on a hold kind; a shape, unmet text, delivered events and the reach of holds on a link kind; clock rules on a lifecycle for case kinds other than applications; authority slot keys as transition actors; the `uphold` and `overturn` purposes; hold and link roles; and a key, a label, a starting move or overdue clock, an appeal lifecycle, a link kind, an opening move and an admitted-while-held flag on an appeal route, whose target becomes its `node`. It also added a `condition` on a gate rule; `qualifies` and `shape` on a linked match; the `bound`, `slot`, `parcelArea`, `vesting`, `ordered` and `category` facts; the `cancel_open_inspections`, `bind_slot` and `set_parcel_area` effects; `parentWhen` on the parent effects, `ifActive` on `resume_parent` and `release_hold`, and `kindInput` on `reverse_parent` and `remand_parent`; the appeal node kinds, `parent` and `nodeOutcomes` on `add_decision_node`; and the `elect_version` step. Contract 0.17.0 added a clock length with no due date (`unit: 'none'`), which may name a town setting as its target; the `on_record` trigger on an operation-of-law move, which takes effect on the date staff record it and fires only from a clock with no due date; a counting profile on a clock rule, which names one of the `countingProfiles` the `StatePack` declares; and disclosure rules on the manifest, at most one per case kind, each with a condition that makes a case disclosable and a citation. Contract 0.18.0 added vocabulary for processes that none of the shipped packs uses yet. On clocks: extension kinds and pools, with a cap that may be a fraction of the length, payload and linked bounds, limitation clocks that bar a later move, a start taken from a date in the payload, a list of milestones or a clock on another case, hours and cutoffs, delivery offsets, restarts, lengths read from the payload and units a local option chooses between days and business days, and derived events built from the earliest or latest of other events. On money: refunds and town payables, fee lines built from other lines, cost shares between payers, escrow accounts, accruing fines that a hold can pause, liens and other recorded instruments. On facts: count, history and sum facts over other cases, a party registry, town facts, decision classes, hearing participation and owner consent. On steps and effects: the `comment_period`, `owner_consent`, `area_election`, `protest_petition`, `offer`, `offer_response`, `referral`, `referral_reply` and `performance_guarantee` steps; the `extend_clock`, `extend_clocks`, `start_clocks_from_list`, `refund_fee`, `town_owes`, `open_escrow`, `close_escrow`, `reduce_fine`, `record_instrument`, `emit_if_covered`, `release_guarantee`, `issue_certificate`, `decide_parent`, `emit_on_children`, `amend_parent_conditions` and `substitute_party` effects (which takes an optional `new_party_address`); and, on a `body_vote`, vote thresholds, seat classes, `excludeSeats`, `extraterritorialVotes`, `noMajority`, `outcomeRules`, `conditionsFrom` and `outcomeFrom`, with `clock_lengths` as something an `elect_version` step can recompute. On the rest of the manifest: an `authorityBy` fact-driven authority on a state, a `decisionClass` and `itemised` on a transition, `decidesParent` on a link kind, `pausesFineAccrual` and `reachesLaterCasesAtParcel` on a hold kind, and certificate kinds, payable kinds, escrow kinds, party kinds and seat classes on the manifest. On appeal routes: a `body` that names the appeal board, `parentLifecycles` and `findingKinds` that choose between routes, a `when.decisionClass`, and a filing window that counts from the date on the move that opens the route. Town authority slots are pinned for every case kind whose lifecycle names one, and a slot can decide on the case panel and the board decision form. Hearings record their participants, parcels can split between areas, and a records requester can be limited. Contract 0.19.0 moved pack data to YAML and dropped the suspension marker value from effect rules. Suspension is a hold kind, and an effect rule with no `effect` is a statute that a classification binds.

- The pack: the manifest's `version` is a string. Each clock and each enforcement answer records the pack version it was made under. It appears in the archive of a town's export, in `/api/version`, and on the **State law** page as "Jurisdiction pack nh version 0.19.0, fingerprint" followed by the first 12 characters of a SHA-256 hash of the whole manifest.
- A rule: when a rule's content must change, add a new `version` of the same key and keep the old one. `ruleByKey` returns the highest version unless a caller asks for one. A clock records the rule key and version it started under, and a notice checklist item records the version of its notice requirement, so a checklist prepared under one version keeps that version's lead clock when proofs are recorded and when an office closure moves due dates.
- A transition: to act on clocks already running, declare a transition under `ruleTransitions` in `pack.yaml`, with a rule key, the from and to versions, a policy of `keep_old` or `switch`, a reason and, where staff have follow-up work, a `remediation` code key. An operator previews and applies it with the `rules-migrate` command. See [upgrading](../operations/upgrading.md).
- Starters, record series and abutter parameters: each carries its own integer `version`.

## Steps for a new pack

1. Copy the folder of the reference pack closest to the new state, rename its prefixes so the keys carry the new state's prefix, the code keys in `pack.yaml` and `code.ts` included, and rename the pack object in `index.ts` and `source.ts`. New Hampshire is the plainest, Maine adds operation of law, local options and town facts, and Kentucky adds a legislative body, citations, recurring reviews and the final action follow-ups.
2. Declare the board types in `boardTypes.yaml`, each with its function and article. The pack's classification keys follow the order of `classifications.yaml`. Write `classificationKeys` in `pack.yaml` only when the pack needs another order, as New Hampshire does.
3. Write the counting policy in `counting.yaml`, and the holidays in `holidays.ts` with the status of each holiday. Name the holidays function in `code.ts` and in `pack.yaml`.
4. Write the rules, one area at a time, with a URL for each citation. List each file under `manifest.rules` in `pack.yaml`, and run `pnpm packs:generate` and the pack's tests after each.
5. Declare the determinations and agency recipients the rules and classifications name.
6. Write the classifications and abutter parameters.
7. Write a lifecycle for each kind of case the state has, at least enforcement cases, inspections and records requests, and name each application classification's lifecycle with `lifecycleKey`. Declare the pack's events, switches, hold kinds and link kinds as the lifecycles need them.
8. Declare the local options and town facts, with their citations and constraints.
9. Fill in `roles`. Name a key for each required role, and set an optional role to `null` where the state has no such rule. Fill in the rest of the parts that `PackSourceSchema` in `src/features/packs/source/sourceSchema.ts` declares: `spatial`, `labels`, `recordsRequests`, `portal`, `docsSlug`, `orderTexts`, `licenseTypes`, `defaultLicenseTypes`, `licenseLookup`, `stateCodeSections`, `inspectionSettingsDefault`, `appealRoutes`, `parcelIdFormats`, `ruleAreas`, `ruleTransitions` and `restrictionFee`.
10. Write the record series and their defaults.
11. Write the exemption list for the state's public records law.
12. Write the starters, list them under `files.starters` in `pack.yaml`, and run the starter test.
13. Put the pack in the shared suite as [Adding a pack to the suite](#adding-a-pack-to-the-suite) lists: write the scenario fixture, add the pack to `SUITE_PACKS` and to the list in `fixtures.test.ts`, give it an entry, or `NOT_APPLICABLE` where allowed, in every map in `PER_PACK_MAPS`, and record its pins.
14. Add the pack to the map in `src/features/packs/registry.ts`, and its abutter code to `registryAbutters.ts`, then set `CHIBAN_PACK` to its id. The compose file in `deploy` passes `CHIBAN_PACK` through to the containers, so setting it in the environment or the `.env` next to the compose file is enough.
15. Run `pnpm packs:generate` and commit the generated source with the YAML. Then run `CHIBAN_PACK=<id> pnpm docs:generate` to write the deadlines and starter pages the pack produces, then run `pnpm docs:generate` to bring the pages that do not belong to a state back to the default pack. Add the pack's pages to `docs-site/sidebars.ts`, and its id to the comparison in `scripts/docsSite/generatedPages.test.ts`, which checks the committed pages against the generator.

The pack contract covers what New Hampshire, Maine and Kentucky need. A state whose law needs a rule kind the schema does not have, a step or effect the engine does not have, a clock that starts on an event the engine does not record, a board function the engine does not have, an operation of law combination the engine refuses, or a feature with no role still needs engine work before its pack can express it. The abutter strategy, the resolver and the holidays function are code a pack has to provide.
