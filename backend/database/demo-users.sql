--
-- PostgreSQL database dump
--

\restrict RsITz9CPCQ3egT2kOhbaSY8Axb70gZBarj6l4hZL3pFuLoFvTukmnG1Dwa4Kcdh

-- Dumped from database version 18.7 (Debian 18.7-1.pgdg13+2)
-- Dumped by pg_dump version 18.7 (Debian 18.7-1.pgdg13+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.users (id, username, password_hash, global_role, status, must_change_password, created_at, updated_at, email, email_verified_at) FROM stdin;
8225c5c5-9a5f-4c5b-87ed-030bcdeef68e	baoan	$argon2id$v=19$m=65536,t=3,p=4$AASgOel8dO9ZpuMxYfHTlA$XX9Xj9bLDHNUnpNm1PNMWKtfmJhfGcScL1UZ6I0AacI	user	active	f	2026-12-18 08:20:57.413611+00	2026-12-18 08:28:28.866781+00	vobaoan123@gmail.com	2026-12-18 08:23:43.356045+00
5bedc689-566d-4934-a0e3-ea7e8637559f	admin	$argon2id$v=19$m=65536,t=3,p=4$ypjO6v4OzarKgSxl/I50mg$GlqCDTG0nAp6U2Y28Y0dQ35g/eFH5sCeb0/8bzhyi7k	admin	active	f	2026-12-18 07:53:26.12693+00	2026-12-18 09:28:40.122462+00	n23dcat001@student.ptithcm.edu.vn	2026-12-18 08:07:13.595666+00
66213429-ee41-4791-8b80-fd9f54977e7c	testfile_a418e2	$argon2id$v=19$m=65536,t=3,p=4$2N4s9llyz0W7LGLN3qkKSQ$iREXBOmBw+VrknSTAi2qZPFt0t/TWF0h/u0eySYfCfg	user	active	f	2026-12-18 08:33:56.063185+00	2026-12-18 10:19:58.416452+00	baoancutehotme@gmail.com	2026-12-18 10:18:15.261219+00
\.


--
-- PostgreSQL database dump complete
--

\unrestrict RsITz9CPCQ3egT2kOhbaSY8Axb70gZBarj6l4hZL3pFuLoFvTukmnG1Dwa4Kcdh

