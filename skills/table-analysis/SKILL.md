---
name: table-analysis
description: Answer questions from the local tables that agentic-gateway serves as a read-only SQL data source - find tables, read their schema, check data quality, write SQLite queries and report results with source, date, licence and caveats. Use with any data-analysis, dashboard or report workflow that needs a data warehouse connection; not for changing data or for live public feeds.
---

# Table Analysis over a Read-Only SQL Source

Use this skill when `gateway.tables.*` tools are present. They act as the data warehouse for analysis, chart, dashboard
and validation workflows. If they are missing, the operator has not started Gateway with `--tables`; say so and offer to
work from CSV files instead.

## Workflow

1. **Find**: `gateway.tables.list`. Use `search` with a word from the question. Note the row count and `asOf` date.
2. **Read the schema**: `gateway.tables.describe` for each table you will use. Read the row meaning and the caveat before
   you choose a metric. Join on the listed foreign keys only.
3. **Check quality**: `gateway.tables.profile` on the columns that matter. Look at empty values, letter-case variants and
   outliers. `rare` lists the least common categories, where misspellings show up; `future` counts dates after today.
   Counts are exact, so do not describe them as sampled. Every foreign key was checked when the tables were loaded.
4. **Query**: `gateway.tables.query` with one `SELECT` or `WITH` query. Count, group and filter in SQL. If `truncated` is
   true, the rows are only part of the answer: aggregate or page with `ORDER BY` and `LIMIT`/`OFFSET`.
5. **Check the result**: compare totals before and after a join. Joining parents to several children repeats the parent
   rows, so use `count(DISTINCT id)`.
6. **Report**: give the figure, the query, the source, the `asOf` date, the licence credit and the caveat.

## SQLite dialect

| Need | Write |
|---|---|
| Month of a date | `strftime('%Y-%m', day)` |
| Start of month | `date(day, 'start of month')` |
| Days between | `julianday(b) - julianday(a)` |
| Match without case | `lower(name) LIKE '%tan%'` |
| Decimal division | `1.0 * a / nullif(b, 0)` |
| Histogram bins of 100 | `floor(x / 100.0) * 100`, then `GROUP BY` |
| Filter on a window | wrap it in a CTE, then filter |
| Middle and spread | `median(x)`, `percentile_cont(x, 0.95)`, `stddev(x)`, `corr(x, y)` |
| List tables or columns | `information_schema.tables`, `information_schema.columns`; the schema is `main`, not `public` |

Dates are ISO text and booleans are 0 or 1. There is no `ILIKE`, `DATE_TRUNC`, `QUALIFY` or `::type`.

## Limits

- Results stop at `maxRows` (default 100, at most 1,000) and a size limit. Queries stop at a time limit.
- Tables are a copy read at a point in time. A table's caveat applies to every figure taken from it.
- For a chart or dashboard, group or bin in SQL first and embed the grouped rows, with the source and date in a footnote.
- For CSV, JSON or Markdown output, pass the rows to `gateway.transfer.serialize_records`.
