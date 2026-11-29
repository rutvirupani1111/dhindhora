-- Daily counters for the two Gemini helpers: filling the parchi by voice or from a pasted message, and copying a
-- promo into another language. Only a number per actor per day is kept here: never the audio, the pasted text,
-- the words heard or the model's answer. A new table, nothing else changes.
create table if not exists ai_usage (
  key  text not null,   -- 'fill:<user id>', 'translate:<user id>', or 'all' for the whole site's day
  day  date not null,
  n    int  not null default 0 check (n >= 0),
  primary key (key, day)
);
