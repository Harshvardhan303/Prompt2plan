-- Migration: 20261217_001_protect_attempt_history_delete.sql
-- Non-destructive policy refinement:
-- Protect historical revision_attempts and assessment_attempts from direct deletion
-- by the authenticated role, while preserving SELECT/INSERT for own records and
-- ON DELETE CASCADE for account deletion (auth.users) and parent plan cleanup.

drop policy if exists "rev_attempts_delete_own" on public.revision_attempts;
drop policy if exists "assess_attempts_delete_own" on public.assessment_attempts;

revoke delete on public.revision_attempts from authenticated;
revoke delete on public.assessment_attempts from authenticated;
