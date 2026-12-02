# Supabase public CA

The bundled certificate is public trust material, not a database credential.
It was downloaded over verified HTTPS on 2026-12-02 from:

https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

Subject: Supabase Root 2021 CA.
DER SHA-256: 80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA.
Expiry: 2031-04-26.

The local SUPABASE_DB_URL uses sslmode=verify-full and sslrootcert pointing to
the absolute path of this file. After moving the checkout, update that path.
The certificate is loaded only for the database client, not installed into the
system trust store. Review the official download when rotating the certificate.

See [Supabase SSL guidance](https://supabase.com/docs/guides/database/psql).
