#!/usr/bin/env node
/**
 * Create (or repair) the RCA demo accounts via the Supabase Auth Admin API.
 *
 * ⚠️  DEMONSTRATION DATA ONLY — every account uses the public demo password
 *     `RcaDemo!2026`. Never point this at production users.
 *
 * Why this exists: `supabase/seed.sql` §1 inserts rows directly into
 * `auth.users`, which only runs under local tooling (`supabase db reset`) and
 * depends on pgcrypto being resolvable. On a hosted project that silently
 * leaves you with no users and GoTrue's "Invalid login credentials". This
 * script instead uses the Admin API — GoTrue creates and confirms the users
 * and hashes the passwords itself. UUIDs match seed.sql exactly, so loading
 * seed.sql afterwards is safe (its §1 inserts become no-ops) and sections
 * 2+ (departments, memberships, demo data) line up.
 *
 * Usage (after migrations are applied to the target project):
 *   npm run seed:users
 *
 * Configuration (first hit wins):
 *   1. Shell environment: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and
 *      SUPABASE_SERVICE_ROLE_KEY.
 *   2. apps/web/.env.local — put SUPABASE_SERVICE_ROLE_KEY there (server-only,
 *      never commit it) and the script reads URL + key from it.
 *
 * Re-running is safe and repairs passwords: existing demo users get their
 * password reset to the demo password and email re-confirmed.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const DEMO_PASSWORD = 'RcaDemo!2026';

const DEPARTMENTS = {
  operations: '22222222-2222-4222-8222-222222222201',
  grounds: '22222222-2222-4222-8222-222222222202',
};

/** Mirrors supabase/seed.sql §1 (ids, emails, roles) + §3 profile details. */
const DEMO_USERS = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    email: 'admin@rca.rw',
    first_name: 'System',
    last_name: 'Administrator',
    role: 'super_admin',
    status: 'active',
    employee_number: 'RCA-0001',
    hire_date: '2024-01-15',
    phone: '+250788000001',
    department_id: DEPARTMENTS.operations,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    email: 'operations@rca.rw',
    first_name: 'Aline',
    last_name: 'Uwase',
    role: 'operations_manager',
    status: 'active',
    position: 'Operations Manager',
    employee_number: 'RCA-0002',
    hire_date: '2024-02-01',
    phone: '+250788000002',
    department_id: DEPARTMENTS.operations,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    email: 'management@rca.rw',
    first_name: 'Patrick',
    last_name: 'Habimana',
    role: 'association_management',
    status: 'active',
    position: 'General Manager',
    employee_number: 'RCA-0003',
    hire_date: '2023-06-01',
    phone: '+250788000003',
    department_id: DEPARTMENTS.operations,
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    email: 'grounds.head@rca.rw',
    first_name: 'Eric',
    last_name: 'Niyonzima',
    role: 'department_head',
    status: 'active',
    position: 'Head of Grounds',
    employee_number: 'RCA-0004',
    hire_date: '2024-03-10',
    phone: '+250788000004',
    department_id: DEPARTMENTS.grounds,
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    email: 'staff.one@rca.rw',
    first_name: 'Claudine',
    last_name: 'Mukamana',
    role: 'staff',
    status: 'active',
    position: 'Groundskeeper',
  },
  {
    id: '11111111-1111-4111-8111-111111111106',
    email: 'staff.two@rca.rw',
    first_name: 'Jean',
    last_name: 'Claude',
    role: 'staff',
    status: 'active',
    position: 'Equipment Officer',
  },
  {
    id: '11111111-1111-4111-8111-111111111107',
    email: 'guest@rca.rw',
    first_name: 'External',
    last_name: 'Guest',
    role: 'external_user',
    status: 'active',
  },
  {
    id: '11111111-1111-4111-8111-111111111108',
    email: 'former.staff@rca.rw',
    first_name: 'Former',
    last_name: 'Staff',
    role: 'staff',
    status: 'inactive',
  },
];

/** Minimal KEY=value parser for apps/web/.env.local (no dotenv dependency). */
function readEnvLocal() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const path = join(root, 'apps', 'web', '.env.local');
  const values = {};
  if (!existsSync(path)) return values;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  return values;
}

async function main() {
  const fileEnv = readEnvLocal();
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || fileEnv.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || fileEnv.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    console.error(
      'Missing Supabase admin configuration.\n' +
        'Set SUPABASE_SERVICE_ROLE_KEY (Project Settings → API → service_role secret)\n' +
        'in your shell or in apps/web/.env.local, then re-run: npm run seed:users',
    );
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Index existing users by email so re-runs repair instead of duplicating.
  const byEmail = new Map();
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    for (const user of data.users) byEmail.set(user.email?.toLowerCase(), user.id);
    if (data.users.length < 100) break;
  }

  let failures = 0;

  for (const demo of DEMO_USERS) {
    const metadata = {
      first_name: demo.first_name,
      last_name: demo.last_name,
      role: demo.role,
      status: demo.status,
      ...(demo.position ? { position: demo.position } : {}),
    };

    try {
      const existingId = byEmail.get(demo.email);
      let userId;

      if (existingId) {
        const { error } = await supabase.auth.admin.updateUserById(existingId, {
          password: DEMO_PASSWORD,
          email_confirm: true,
          user_metadata: metadata,
        });
        if (error) throw new Error(error.message);
        userId = existingId;
        console.log(`  updated  ${demo.email} (password reset, email confirmed)`);
      } else {
        const { data, error } = await supabase.auth.admin.createUser({
          id: demo.id,
          email: demo.email,
          password: DEMO_PASSWORD,
          email_confirm: true,
          user_metadata: metadata,
        });
        if (error) throw new Error(error.message);
        userId = data.user.id;
        console.log(`  created  ${demo.email}`);
      }

      // The handle_new_user trigger normally builds the profile from the
      // metadata above; upsert anyway so pre-existing/partial profiles are
      // repaired (role changes are trigger-guarded — warn, don't fail).
      const { error: profileError } = await supabase.from('profiles').upsert(
        {
          id: userId,
          first_name: demo.first_name,
          last_name: demo.last_name,
          email: demo.email.toLowerCase(),
          role: demo.role,
          status: demo.status,
          ...(demo.position ? { position: demo.position } : {}),
          ...(demo.employee_number ? { employee_number: demo.employee_number } : {}),
          ...(demo.hire_date ? { hire_date: demo.hire_date } : {}),
          ...(demo.phone ? { phone: demo.phone } : {}),
          ...(demo.department_id ? { department_id: demo.department_id } : {}),
        },
        { onConflict: 'id' },
      );
      if (profileError) {
        console.warn(`  ⚠ profile upsert for ${demo.email}: ${profileError.message} (auth user kept; apply migrations, then re-run to create profiles)`);
      }
    } catch (error) {
      failures += 1;
      console.error(`  ✗ ${demo.email}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (failures > 0) {
    console.error(`\nDone with ${failures} failure(s).`);
    process.exit(1);
  }

  console.log(
    `\nDemo accounts ready. Sign in with any of them using password ${DEMO_PASSWORD} ` +
      `(admin@rca.rw = super_admin). Then load supabase/seed.sql §2+ for departments and demo data ` +
      `(§1 will skip these users). DEMO ONLY — never run against production.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
