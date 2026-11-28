-- Reports become a review queue, logos also hold product photos, and remixes count once per network.
-- Every table here is small (tens of rows), so each change is a single statement.

-- A report is keyed by the reporter's network (hashed IP), not by a guest id anyone can mint.
-- trusted: the reporter was a member, or a guest whose cookie was at least an hour old.
alter table reports add column if not exists trusted boolean not null default false;
alter table reports add column if not exists actor_id text;

-- The owner of a hidden link can ask for it to be looked at again.
alter table projects add column if not exists appealed_at timestamptz;

-- Product photos share the logos table: same 64 KB WebP cap, up to 1280 px on a side.
alter table logos add column if not exists kind text not null default 'logo';
alter table logos drop constraint if exists logos_kind_check;
alter table logos add constraint logos_kind_check check (kind in ('logo', 'photo'));
alter table logos drop constraint if exists logos_width_check;
alter table logos add constraint logos_width_check check (width between 1 and 1280);
alter table logos drop constraint if exists logos_height_check;
alter table logos add constraint logos_height_check check (height between 1 and 1280);

-- One row per (video, network) that remixed it; remix_count goes up only when a row is new.
create table if not exists remix_log (
  source_id  text not null references projects(id) on delete cascade,
  ip_key     text not null,
  created_at timestamptz not null default now(),
  primary key (source_id, ip_key)
);
