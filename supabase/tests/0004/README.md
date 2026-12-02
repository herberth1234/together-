# Tests for migration 0004

These run on a temporary local PostgreSQL 17.11. They never connect to Supabase. Linux or WSL only.

Copy this folder outside the app, run `npm install`, then:

    node run.mjs <repo folder>                                # builds from migrations 0001-0003
    node run.mjs <repo folder> --dump <production schema.sql> # builds from a production schema export
    node run.mjs <repo folder> --break <name>                 # removes one protection; tests must FAIL

Break names: `lock`, `dependency`, `overpay`, `membership`, `rls`, `leftover`, `grants`,
`cancelperm`, `recorder`, `names`, `namestable`, `namelock`, `total`, `edit`, `remove`, `softread`.
