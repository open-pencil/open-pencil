-- 0009 reset every item to 1970-01-01 to read them all again, but GitHub's issue list answers
-- nothing for a `since` at the Unix epoch, so the sync saw an empty page and stopped. Items still
-- at that date go to 2000-01-01, before the repository existed, which GitHub answers in full.
UPDATE repo_items SET updated_at = '2000-01-01T00:00:00.000Z'
WHERE updated_at = '1970-01-01T00:00:00.000Z';
