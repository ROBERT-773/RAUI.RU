ALTER TABLE media
  ADD COLUMN scene text CONSTRAINT media_scene_allowed
    CHECK (scene IN ('facade','entrance','elevator','window_view','bathroom','room','hallway','kitchen','balcony','surroundings')),
  ADD COLUMN scene_status text CONSTRAINT media_scene_status_allowed
    CHECK (scene_status IN ('pending','done'));
