-- Composition du CAC 40 au 10/12/2026 (40 valeurs), avec alias pour la recherche.
--
-- Idempotente : peut être rejouée sans erreur (upsert sur le ticker). Pour une future révision
-- de l'indice, créer une NOUVELLE migration sur le même modèle : les valeurs absentes de la liste
-- passent à in_cac40 = false (elles restent en base pour conserver leur historique).
--
-- La recherche ignore déjà les accents et la casse : les alias servent surtout aux noms courts,
-- anciens noms et graphies alternatives (« Total », « Socgen », « GDF Suez »…). Pas de nom de
-- marque seul (ex. « Gucci ») ni d'alias ambigu (ex. « Dassault », « SG »).

-- Table temporaire (supprimée en fin de migration) contenant la composition de référence.
create temporary table cac40_composition (ticker, isin, name, exchange, aliases) as
  values
    ('SU.PA',    'FR0000121972', 'Schneider Electric',        'XPAR', array['Schneider']),
    ('TTE.PA',   'FR0000120271', 'TotalEnergies',             'XPAR', array['Total', 'Total Energies']),
    ('AIR.PA',   'NL0000235190', 'Airbus',                    'XPAR', array['Airbus Group', 'EADS']),
    ('AI.PA',    'FR0000120073', 'Air Liquide',               'XPAR', array['AirLiquide']),
    ('SAF.PA',   'FR0000073272', 'Safran',                    'XPAR', array[]::text[]),
    ('BNP.PA',   'FR0000131104', 'BNP Paribas',               'XPAR', array['BNP']),
    ('MC.PA',    'FR0000121014', 'LVMH',                      'XPAR', array['LVMH Moët Hennessy Louis Vuitton', 'Moët Hennessy Louis Vuitton']),
    ('OR.PA',    'FR0000120321', 'L''Oréal',                  'XPAR', array['L''Oreal', 'Loreal', 'L Oreal']),
    ('SAN.PA',   'FR0000120578', 'Sanofi',                    'XPAR', array['Sanofi-Aventis']),
    ('CS.PA',    'FR0000120628', 'Axa',                       'XPAR', array[]::text[]),
    ('DG.PA',    'FR0000125486', 'Vinci',                     'XPAR', array[]::text[]),
    ('EL.PA',    'FR0000121667', 'EssilorLuxottica',          'XPAR', array['Essilor', 'Luxottica', 'Essilor Luxottica']),
    ('GLE.PA',   'FR0000130809', 'Société Générale',          'XPAR', array['Societe Generale', 'SocGen', 'Socgen']),
    ('ENGI.PA',  'FR0010208488', 'Engie',                     'XPAR', array['GDF Suez']),
    ('RMS.PA',   'FR0000052292', 'Hermès',                    'XPAR', array['Hermes', 'Hermès International']),
    ('BN.PA',    'FR0000120644', 'Danone',                    'XPAR', array[]::text[]),
    ('LR.PA',    'FR0010307819', 'Legrand',                   'XPAR', array[]::text[]),
    ('SGO.PA',   'FR0000125007', 'Saint-Gobain',              'XPAR', array['Saint Gobain', 'Compagnie de Saint-Gobain']),
    ('STMPA.PA', 'NL0000226223', 'STMicroelectronics',        'XPAR', array['STMicro', 'ST Micro', 'STM', 'ST Microelectronics']),
    ('ORA.PA',   'FR0000133308', 'Orange',                    'XPAR', array['France Télécom']),
    ('MT.AS',    'LU1598757687', 'ArcelorMittal',             'XAMS', array['Arcelor', 'Mittal', 'Arcelor Mittal']),
    ('ML.PA',    'FR001400AJ45', 'Michelin',                  'XPAR', array[]::text[]),
    ('PUB.PA',   'FR0000130577', 'Publicis',                  'XPAR', array['Publicis Groupe']),
    ('HO.PA',    'FR0000121329', 'Thales',                    'XPAR', array[]::text[]),
    ('VIE.PA',   'FR0000124141', 'Veolia',                    'XPAR', array['Veolia Environnement']),
    ('KER.PA',   'FR0000121485', 'Kering',                    'XPAR', array['PPR']),
    ('CAP.PA',   'FR0000125338', 'Capgemini',                 'XPAR', array['Cap Gemini']),
    ('ACA.PA',   'FR0000045072', 'Crédit Agricole',           'XPAR', array['Credit Agricole', 'Crédit Agricole SA']),
    ('DSY.PA',   'FR0014003TT8', 'Dassault Systèmes',         'XPAR', array['Dassault Systemes', '3DS']),
    ('RI.PA',    'FR0000120693', 'Pernod Ricard',             'XPAR', array['Pernod', 'Ricard']),
    ('ENX.PA',   'NL0006294274', 'Euronext',                  'XPAR', array[]::text[]),
    ('CA.PA',    'FR0000120172', 'Carrefour',                 'XPAR', array[]::text[]),
    ('URW.PA',   'FR0013326246', 'Unibail-Rodamco-Westfield', 'XPAR', array['Unibail', 'URW', 'Unibail Rodamco Westfield']),
    ('BVI.PA',   'FR0006174348', 'Bureau Veritas',            'XPAR', array['Veritas']),
    ('EN.PA',    'FR0000120503', 'Bouygues',                  'XPAR', array[]::text[]),
    ('ERF.PA',   'FR0014000MR3', 'Eurofins Scientific',       'XPAR', array['Eurofins']),
    ('STLAP.PA', 'NL00150001Q9', 'Stellantis',                'XPAR', array['PSA', 'Peugeot', 'Fiat Chrysler']),
    ('AC.PA',    'FR0000120404', 'Accor',                     'XPAR', array['AccorHotels']),
    ('FGR.PA',   'FR0000130452', 'Eiffage',                   'XPAR', array[]::text[]),
    ('RNO.PA',   'FR0000131906', 'Renault',                   'XPAR', array['Renault Group', 'Groupe Renault']);

insert into public.securities (ticker, isin, name, exchange, currency, in_cac40, aliases)
select ticker, isin, name, exchange, 'EUR', true, aliases
from cac40_composition
on conflict (ticker) do update
  set isin     = excluded.isin,
      name     = excluded.name,
      exchange = excluded.exchange,
      currency = excluded.currency,
      in_cac40 = true,
      aliases  = excluded.aliases;

-- Les valeurs qui ne font plus partie de l'indice sont conservées mais marquées hors CAC 40.
update public.securities s
set in_cac40 = false
where s.in_cac40
  and s.ticker not in (select ticker from cac40_composition);

-- Garde-fou : la migration échoue (et est annulée) si le compte n'est pas exactement 40.
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.securities where in_cac40;
  if v_count <> 40 then
    raise exception 'Composition du CAC 40 incohérente : % valeurs au lieu de 40', v_count;
  end if;
end;
$$;

drop table cac40_composition;
