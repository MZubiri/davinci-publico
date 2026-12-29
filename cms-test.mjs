import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon; create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create schema storage;create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);create table storage.objects(bucket_id text,name text);
insert into auth.users values(auth.uid());`);
await db.exec(
  await readFile("supabase/migrations/202612290001_cms.sql", "utf8"),
);
const save = (section, revision = 0) =>
  db
    .query(
      "update web_sections set content='[{}]', revision=$1+1 where section=$2 and revision=$1 returning revision",
      [revision, section],
    )
    .then((r) => r.rows.length);
await db.exec("set role anon");
await assert.rejects(save("Portada"));
await db.exec("set role authenticated");
assert.equal(await save("Portada"), 0);
await db.exec(
  "reset role; insert into web_staff values(auth.uid(),'editor');set role authenticated",
);
assert.equal(await save("Pagos"), 0);
assert.equal(await save("Contacto"), 0);
assert.deepEqual(await Promise.all([save("Portada"), save("Portada")]), [1, 0]);
await db.exec(
  "reset role;update web_staff set role='admin';set role authenticated",
);
assert.equal(await save("Pagos"), 1);
assert.equal(await save("Pagos"), 0);
await db.close();
console.log("Permisos y control de versiones OK");
