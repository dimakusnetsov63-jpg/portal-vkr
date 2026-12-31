-- SEC-3: explicit grants for clean installations with auto-exposure disabled.
grant select, insert, update, delete on table
  public.training_courses,
  public.training_progress,
  public.training_departments
to service_role;
