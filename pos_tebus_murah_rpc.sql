-- ==============================================================================
-- SHINEMART POS RPC: public.wp_rpc_public_tebus_murah_list
-- Jalankan 1x di SQL Editor Supabase POS (sspafsuypniwbzzbvlfq)
-- Tujuan: Mengembalikan daftar promo Tebus Murah aktif secara READ-ONLY
--         untuk fitur Cetak Flyer A4 / IG Post / IG Reels di Admin Katalog.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.wp_rpc_public_tebus_murah_list(
  p_branch_code text DEFAULT 'CAB-01'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prod_rel text;
  v_unit_rel text;
  v_unit_join text := 'LEFT JOIN (SELECT NULL::text AS id) u ON false';
  v_prod_join text := 'LEFT JOIN (SELECT NULL::text AS id) p ON false';
  v_sql text;
  v_result jsonb := '[]'::jsonb;
BEGIN
  -- 1. Deteksi otomatis tabel produk yang direferensikan foreign key product_id
  SELECT format('%I.%I', n.nspname, c.relname)
    INTO v_prod_rel
  FROM pg_constraint con
  JOIN pg_attribute att
    ON att.attrelid = con.conrelid
   AND att.attnum = con.conkey[1]
  JOIN pg_class c
    ON c.oid = con.confrelid
  JOIN pg_namespace n
    ON n.oid = c.relnamespace
  WHERE con.conrelid = 'public.wp_tebus_murah_promos'::regclass
    AND con.contype = 'f'
    AND att.attname = 'product_id'
  LIMIT 1;

  IF v_prod_rel IS NULL THEN
    IF to_regclass('public.wp_products') IS NOT NULL THEN
      v_prod_rel := 'public.wp_products';
    ELSIF to_regclass('public.products') IS NOT NULL THEN
      v_prod_rel := 'public.products';
    END IF;
  END IF;

  -- 2. Deteksi otomatis tabel satuan produk yang direferensikan foreign key product_unit_id
  SELECT format('%I.%I', n.nspname, c.relname)
    INTO v_unit_rel
  FROM pg_constraint con
  JOIN pg_attribute att
    ON att.attrelid = con.conrelid
   AND att.attnum = con.conkey[1]
  JOIN pg_class c
    ON c.oid = con.confrelid
  JOIN pg_namespace n
    ON n.oid = c.relnamespace
  WHERE con.conrelid = 'public.wp_tebus_murah_promos'::regclass
    AND con.contype = 'f'
    AND att.attname = 'product_unit_id'
  LIMIT 1;

  IF v_unit_rel IS NULL THEN
    IF to_regclass('public.wp_product_units') IS NOT NULL THEN
      v_unit_rel := 'public.wp_product_units';
    ELSIF to_regclass('public.product_units') IS NOT NULL THEN
      v_unit_rel := 'public.product_units';
    END IF;
  END IF;

  IF v_prod_rel IS NOT NULL THEN
    v_prod_join := format('LEFT JOIN %s p ON p.id::text = tm.product_id::text', v_prod_rel);
  END IF;

  IF v_unit_rel IS NOT NULL THEN
    v_unit_join := format('LEFT JOIN %s u ON u.id::text = tm.product_unit_id::text', v_unit_rel);
  END IF;

  -- 3. Ambil data Tebus Murah aktif + metadata produk/satuan secara fleksibel (via to_jsonb)
  v_sql := format($q$
    SELECT coalesce(jsonb_agg(item_obj), '[]'::jsonb)
    FROM (
      SELECT jsonb_build_object(
        'id', tm.id,
        'branch_code', tm.branch_code,
        'title', coalesce(tm.title, ''),
        'min_cart_total', coalesce(tm.min_cart_total, 0),
        'product_id', tm.product_id,
        'product_unit_id', tm.product_unit_id,
        'tebus_price', coalesce(tm.tebus_price, 0),
        'max_qty_per_tx', coalesce(tm.max_qty_per_tx, 0),
        'start_date', tm.start_date,
        'end_date', tm.end_date,
        'is_active', coalesce(tm.is_active, true),
        'created_at', tm.created_at,
        'updated_at', tm.updated_at,
        'sku', coalesce(
          nullif(trim(pj->>'sku'), ''),
          nullif(trim(pj->>'code'), ''),
          nullif(trim(pj->>'product_code'), ''),
          ''
        ),
        'product_name', coalesce(
          nullif(trim(pj->>'product_name'), ''),
          nullif(trim(pj->>'name'), ''),
          nullif(trim(tm.title), ''),
          'Produk Tebus Murah'
        ),
        'barcode', coalesce(
          nullif(trim(uj->>'barcode'), ''),
          nullif(trim(pj->>'base_barcode'), ''),
          nullif(trim(pj->>'barcode'), ''),
          ''
        ),
        'base_barcode', coalesce(
          nullif(trim(pj->>'base_barcode'), ''),
          nullif(trim(pj->>'barcode'), ''),
          nullif(trim(uj->>'barcode'), ''),
          ''
        ),
        'unit_name', coalesce(
          nullif(trim(uj->>'unit_name'), ''),
          nullif(trim(uj->>'name'), ''),
          nullif(trim(pj->>'base_unit_name'), ''),
          nullif(trim(pj->>'unit_name'), ''),
          nullif(trim(pj->>'unit'), ''),
          'Pcs'
        ),
        'normal_price', coalesce(
          CASE WHEN (uj->>'selling_price') ~ '^[0-9]+(\.[0-9]+)?$' THEN (uj->>'selling_price')::numeric END,
          CASE WHEN (uj->>'price') ~ '^[0-9]+(\.[0-9]+)?$' THEN (uj->>'price')::numeric END,
          CASE WHEN (pj->>'base_selling_price') ~ '^[0-9]+(\.[0-9]+)?$' THEN (pj->>'base_selling_price')::numeric END,
          CASE WHEN (pj->>'selling_price') ~ '^[0-9]+(\.[0-9]+)?$' THEN (pj->>'selling_price')::numeric END,
          CASE WHEN (pj->>'price') ~ '^[0-9]+(\.[0-9]+)?$' THEN (pj->>'price')::numeric END,
          0
        ),
        'category_name', coalesce(
          nullif(trim(pj->>'category_name'), ''),
          nullif(trim(pj->>'category'), ''),
          ''
        )
      ) AS item_obj
      FROM public.wp_tebus_murah_promos tm
      %s
      %s
      CROSS JOIN LATERAL (SELECT coalesce(to_jsonb(p), '{}'::jsonb) AS pj) p_json
      CROSS JOIN LATERAL (SELECT coalesce(to_jsonb(u), '{}'::jsonb) AS uj) u_json
      WHERE coalesce(tm.is_active, true) = true
        AND (
          $1 IS NULL
          OR trim($1) = ''
          OR tm.branch_code IS NULL
          OR trim(tm.branch_code) = ''
          OR upper(trim(tm.branch_code)) = upper(trim($1))
          OR upper(trim(tm.branch_code)) = 'ALL'
        )
        AND (
          tm.end_date IS NULL
          OR tm.end_date::timestamptz >= now() - interval '1 day'
        )
      ORDER BY coalesce(tm.min_cart_total, 0) ASC,
               coalesce(tm.tebus_price, 0) ASC,
               tm.created_at DESC
    ) sub;
  $q$, v_prod_join, v_unit_join);

  EXECUTE v_sql INTO v_result USING p_branch_code;
  RETURN coalesce(v_result, '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.wp_rpc_public_tebus_murah_list(text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
