-- Indietro della 0037: toglie l'interruttore D (si torna alle sole foto PVP). Le foto già controllate restano con il loro stato.
delete from pvp_config where chiave = 'foto_altri_portali';
