-- Prompt2Plan Supabase Schema with Row-Level Security (RLS)
-- Run this in Supabase Dashboard -> SQL Editor

create table if not exists public.plans (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  constraints jsonb not null,
  plan jsonb not null,
  mode text not null default 'live',
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_plans_user_id on public.plans(user_id);

create table if not exists public.topics (
  topic_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id) on delete cascade,
  topic_name text not null,
  source_task_id text not null,
  prerequisite_topic_ids jsonb not null default '[]'::jsonb,
  learned_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  next_review_at timestamptz not null,
  review_interval_days integer not null default 1,
  review_count integer not null default 0,
  last_recall_score numeric,
  status text not null default 'learning'
);

create index if not exists idx_topics_user_plan on public.topics(user_id, plan_id);

create table if not exists public.revision_attempts (
  attempt_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id) on delete cascade,
  topic_id text not null references public.topics(topic_id) on delete cascade,
  topic_name text not null,
  revision_date timestamptz not null default now(),
  method text not null,
  questions_attempted integer not null,
  correct_answers integer not null,
  partial_answers numeric not null default 0,
  incorrect_answers integer not null,
  recall_score numeric not null,
  user_explanation text not null default '',
  next_scheduled_review_at timestamptz not null
);

create index if not exists idx_rev_attempts_user_plan on public.revision_attempts(user_id, plan_id);

create table if not exists public.assessments (
  assessment_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id) on delete cascade,
  level text not null,
  unit_id text not null,
  unit_title text not null,
  module_name text,
  chapter_id text,
  topics jsonb not null default '[]'::jsonb,
  status text not null default 'not_started',
  questions jsonb not null default '[]'::jsonb,
  current_attempt jsonb,
  attempts_count integer not null default 0,
  last_score_percent integer,
  weak_topics jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_assessments_user_plan on public.assessments(user_id, plan_id);

create table if not exists public.assessment_attempts (
  attempt_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  assessment_id text not null references public.assessments(assessment_id) on delete cascade,
  plan_id text not null references public.plans(id) on delete cascade,
  level text not null,
  unit_id text not null,
  unit_title text not null,
  completed_at timestamptz not null default now(),
  total_questions integer not null,
  correct_answers integer not null,
  incorrect_answers integer not null,
  score_percent integer not null,
  topic_breakdown jsonb not null default '[]'::jsonb,
  weak_topics jsonb not null default '[]'::jsonb,
  answers jsonb not null default '{}'::jsonb
);

create index if not exists idx_assess_attempts_user_plan on public.assessment_attempts(user_id, plan_id);

create table if not exists public.quiz_sessions (
  session_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id text not null,
  topic_name text not null,
  interleave boolean not null default false,
  questions jsonb not null default '[]'::jsonb,
  answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_quiz_sessions_user on public.quiz_sessions(user_id);

-- Enable Row-Level Security (RLS) on every exposed table
alter table public.plans enable row level security;
alter table public.topics enable row level security;
alter table public.revision_attempts enable row level security;
alter table public.assessments enable row level security;
alter table public.assessment_attempts enable row level security;
alter table public.quiz_sessions enable row level security;

-- Ownership policies (SELECT, INSERT, UPDATE with USING + WITH CHECK, DELETE)
create policy "plans_select_own" on public.plans for select to authenticated using ((select auth.uid()) = user_id);
create policy "plans_insert_own" on public.plans for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "plans_update_own" on public.plans for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "plans_delete_own" on public.plans for delete to authenticated using ((select auth.uid()) = user_id);

create policy "topics_select_own" on public.topics for select to authenticated using ((select auth.uid()) = user_id);
create policy "topics_insert_own" on public.topics for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "topics_update_own" on public.topics for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "topics_delete_own" on public.topics for delete to authenticated using ((select auth.uid()) = user_id);

create policy "rev_attempts_select_own" on public.revision_attempts for select to authenticated using ((select auth.uid()) = user_id);
create policy "rev_attempts_insert_own" on public.revision_attempts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "rev_attempts_delete_own" on public.revision_attempts for delete to authenticated using ((select auth.uid()) = user_id);

create policy "assessments_select_own" on public.assessments for select to authenticated using ((select auth.uid()) = user_id);
create policy "assessments_insert_own" on public.assessments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "assessments_update_own" on public.assessments for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "assessments_delete_own" on public.assessments for delete to authenticated using ((select auth.uid()) = user_id);

create policy "assess_attempts_select_own" on public.assessment_attempts for select to authenticated using ((select auth.uid()) = user_id);
create policy "assess_attempts_insert_own" on public.assessment_attempts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "assess_attempts_delete_own" on public.assessment_attempts for delete to authenticated using ((select auth.uid()) = user_id);

create policy "quiz_sessions_select_own" on public.quiz_sessions for select to authenticated using ((select auth.uid()) = user_id);
create policy "quiz_sessions_insert_own" on public.quiz_sessions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "quiz_sessions_update_own" on public.quiz_sessions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "quiz_sessions_delete_own" on public.quiz_sessions for delete to authenticated using ((select auth.uid()) = user_id);

-- Grant schema and table privileges to Supabase roles
grant usage on schema public to authenticated, service_role;
grant all on all tables in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
