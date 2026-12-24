# Primary seller draft metadata editing
The original product management dialog now supports editing an existing
draft's name, description, active category, whole-baht price and optional
original price. Stock and media are intentionally separate. The existing
product response includes a server-provided opaque revision and variant
presence; editing is restricted to variant-free, unreserved draft products.
The database locks the product and owned active shop, checks the exact current
seller session, verifies the submitted revision and active category, and
changes only those metadata fields. Concurrent changes return PRODUCT_CHANGED
rather than silently overwrite. Publishing, pending review, real payments,
fulfillment, variants and inventory changes are not granted by this edit.

Migration 0065 extends the existing view and adds one scoped SECURITY DEFINER
RPC, seller_product_edit_owned(text,uuid,uuid,text,uuid,text,text,bigint,bigint).
Grant EXECUTE only to the existing scoped marketplace runtime; no raw tables,
no new Worker variable or paid plan. Real root Pages gateway and app wrapper
forward PATCH product details with existing exact selected shop header.

Verified both disposable PostgreSQL lineages for normal edits, whole baht,
wrong shop, stale revision, concurrent edits, variant/pending review guards
and unchanged stock; actual compiled seller UI at 320, 390, 768 and 1440
pixels. Actual signed-in seller acceptance is a distinct remaining test.
