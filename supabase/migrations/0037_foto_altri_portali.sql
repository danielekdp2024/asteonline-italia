-- Interruttore D: foto di altri portali nella stessa catena della fase A (Daniele, 28-29/12/2026). Nasce SPENTO.
-- DA APPLICARE SOLO CON L'OK DI DANIELE, dopo la 0035. Per tornare indietro: supabase/indietro/0037_foto_altri_portali_indietro.sql.
--
-- Con D acceso (e A acceso), per le aste SENZA foto PVP e SENZA foto online la correzione prende le foto del primo
-- portale che ne ha (Aste Giudiziarie, Astalegale, Fallco, Asteannunci), stato «da_controllare» → v4 → online solo le
-- copie approvate, a controllo finito. Le gallerie già online restano identiche.
--   accendere D:  update pvp_config set valore = '"accesa"' where chiave = 'foto_altri_portali';
insert into pvp_config (chiave, valore) values ('foto_altri_portali', '"spenta"') on conflict (chiave) do nothing;
