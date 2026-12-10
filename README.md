# Relevé de site

Toutes les géodonnées publiques d'un site, avant de commencer un projet : parcelle, EGRID et extrait RDPPF,
altitude, géologie, classe de sol et zone sismique SIA 261, bruit, radon, zone à bâtir, inventaires fédéraux,
bâtiments du RegBL — et les tuiles swisstopo du périmètre à télécharger (swissALTI3D, swissSURFACE3D,
SWISSIMAGE, swissBUILDINGS3D en DWG), avec un script Windows et le périmètre en DXF.

Site : https://schmiddecombat90.github.io/releve-site/

## Fonctionnement

- Tout se passe dans le navigateur : les requêtes vont directement aux services publics de la Confédération
  (api3.geo.admin.ch, wms.geo.admin.ch, data.geo.admin.ch, REFRAME). Aucun serveur, aucune donnée enregistrée.
- Le site choisi est gardé dans l'adresse de la page : on peut la copier pour retrouver ou partager le même relevé.
- `src/lib/fiche.ts` : les rubriques de la fiche et les couches interrogées.
- `src/lib/stac.ts` : les produits téléchargeables, le script `.bat` et le DXF.

Ces informations ne remplacent ni l'extrait officiel du registre foncier, ni le plan d'affectation communal,
ni les cartes cantonales des dangers.

## En local

```sh
npm install
npm run dev
```
