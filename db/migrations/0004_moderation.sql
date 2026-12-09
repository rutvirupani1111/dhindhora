-- A video an admin removed after a report stays removed: the owner's 30-day restore cannot bring it back.
alter table projects add column if not exists moderated_at timestamptz;
alter table projects add column if not exists moderation text check (moderation in ('removed'));
