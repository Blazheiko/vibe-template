-- The schema of a database as sorted lines, for comparing two databases (profiles.sh catalog):
-- extensions, enums, tables, columns (by name: their order is not compared), constraints, indexes,
-- triggers, functions and sequences of the user schemas. The `drizzle` schema (the migration
-- journal, whose names differ between a full project and base + template:add) is left out.
WITH user_schemas AS (
    SELECT oid, nspname
    FROM pg_namespace
    WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast', 'drizzle')
      AND nspname NOT LIKE 'pg_temp_%'
      AND nspname NOT LIKE 'pg_toast_temp_%'
),
lines AS (
    SELECT 'extension ' || extname AS line
    FROM pg_extension
    UNION ALL
    SELECT 'enum ' || n.nspname || '.' || t.typname || ' ' || e.enumlabel
    FROM pg_type t
    JOIN user_schemas n ON n.oid = t.typnamespace
    JOIN pg_enum e ON e.enumtypid = t.oid
    UNION ALL
    SELECT 'table ' || n.nspname || '.' || c.relname || ' ' || c.relkind::text
    FROM pg_class c
    JOIN user_schemas n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'v', 'm')
    UNION ALL
    SELECT 'column ' || n.nspname || '.' || c.relname || '.' || a.attname || ' '
        || format_type(a.atttypid, a.atttypmod)
        || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END
        || COALESCE(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
        || CASE WHEN a.attidentity::text <> '' THEN ' identity ' || a.attidentity::text ELSE '' END
        || CASE WHEN a.attgenerated::text <> '' THEN ' generated ' || a.attgenerated::text ELSE '' END
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN user_schemas n ON n.oid = c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE c.relkind IN ('r', 'p', 'v', 'm') AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'constraint ' || n.nspname || '.' || c.relname || ' ' || k.conname || ' '
        || pg_get_constraintdef(k.oid)
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN user_schemas n ON n.oid = c.relnamespace
    UNION ALL
    SELECT 'index ' || pg_get_indexdef(i.indexrelid)
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN user_schemas n ON n.oid = c.relnamespace
    UNION ALL
    SELECT 'trigger ' || pg_get_triggerdef(t.oid)
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN user_schemas n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
    UNION ALL
    SELECT 'function ' || replace(pg_get_functiondef(p.oid), E'\n', ' ')
    FROM pg_proc p
    JOIN user_schemas n ON n.oid = p.pronamespace
    WHERE p.prokind IN ('f', 'p')
      AND NOT EXISTS (
          SELECT 1 FROM pg_depend dep
          WHERE dep.classid = 'pg_proc'::regclass AND dep.objid = p.oid AND dep.deptype = 'e'
      )
    UNION ALL
    SELECT 'sequence ' || n.nspname || '.' || c.relname
    FROM pg_class c
    JOIN user_schemas n ON n.oid = c.relnamespace
    WHERE c.relkind = 'S'
)
SELECT line FROM lines ORDER BY line;
