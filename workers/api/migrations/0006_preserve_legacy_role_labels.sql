-- Converge fresh and existing split-lineage databases without rewriting 0001.
-- The Worker lineage already permits these legacy labels. Retain existing users;
-- storing a role label is not an authorization grant.
ALTER TABLE public.users
  ADD CONSTRAINT users_role_converged_check CHECK (
    role IN ('customer', 'seller', 'center_staff', 'center_admin', 'center_superadmin',
             'owner', 'admin', 'staff')
  ) NOT VALID;
ALTER TABLE public.users VALIDATE CONSTRAINT users_role_converged_check;
ALTER TABLE public.users DROP CONSTRAINT users_role_check;
ALTER TABLE public.users RENAME CONSTRAINT users_role_converged_check TO users_role_check;
