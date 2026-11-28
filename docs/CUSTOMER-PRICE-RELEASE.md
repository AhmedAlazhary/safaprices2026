# Customer price release workflow

The customer portal reads only the active version under
`publicClientPriceVersions/{versionId}/destinations`. It never reads drafts or
internal workbook columns such as market price or commission. Drafts and
version history remain in private Firestore collections.

## Preparing a release

1. Import `Sheet2` or `Sheet2 (3)` from the approved pricing workbook in the
   internal price editor. The importer compares matching public sheets and
   refuses to choose if their content differs.
2. Review the full destination and price list. Import map coordinates only as
   candidates, explicitly approve each place match, and confirm the coordinate
   source before saving the draft.
3. Save the draft and preview it.
4. Press **نشر الأسعار للعملاء** and confirm. A transaction checks the draft
   revision and current version, writes the sanitized destination fields to
   both private version history and `publicClientPriceVersions/{versionId}`,
   then updates `clientPriceControl/current` to activate that version.
5. The public portal reads the control document and then only the active public
   destination collection. No JSON or repository update is required.

Older public versions remain immutable and become unreadable to customers once
the active pointer moves. Firestore rules in this repository are local source
only; they have not been deployed.
