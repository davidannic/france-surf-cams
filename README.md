# France Surf Cams

Les webcams surf et plage de toutes les côtes françaises sur une seule page, triées par zone : Pays Basque, Landes, Gironde, Charentes, Pays de la Loire, Bretagne, Normandie, Hauts-de-France, Languedoc, Côte d'Azur et La Réunion.

Sources : [Viewsurf](https://www.viewsurf.com/univers/surf) (rubriques surf et plage, caméras côtières uniquement), [GoSurf](https://www.gosurf.fr/) (même groupe et même lecteur que Viewsurf) et les caméras de la [ville de Biarritz](https://www.biarritz.fr/).

## Utilisation

En ligne : https://france-surf-cams.pages.dev, réservé aux abonnés (connexion Cloudflare Access). En local, la page a besoin des fonctions du serveur (`/api/…`) : `npx wrangler pages dev .` (sans Cloudflare Access ni limite d'appareils).

### Hébergement

- **Cloudflare Pages**, relié à ce dépôt GitHub (privé) : chaque push sur `main` republie le site. Réglages : aucune commande de build, dossier de sortie `/`.
- **Accès** : Cloudflare Access (Zero Trust, offre gratuite jusqu'à 50 personnes) protège `france-surf-cams.pages.dev` et les versions de test `*.france-surf-cams.pages.dev`. Chaque abonné se connecte avec son email et reçoit un code à usage unique ; la connexion dure 1 mois.
- **Ajouter ou retirer un abonné** : Zero Trust → Access controls → Policies → « Cloudflare Pages Preview URLs » (la politique de l'application, malgré son nom) → Configure → Include → Emails. Pour couper tout de suite l'accès d'une personne retirée : Team & Resources → Users → la personne → *Revoke session*.
- Le réglage se fait dans Zero Trust, pas dans ce dépôt : il n'y a plus de mot de passe dans le code.
- Le lien « Se déconnecter » en bas de page ferme la session Access sur l'appareil.
- **Mode clair / sombre** : bouton soleil/lune en haut de page. Sans choix, la page suit le réglage du téléphone.
- **2 appareils par abonné** : `functions/_middleware.js` donne un identifiant à chaque navigateur et garde, par email, les appareils dans l'espace KV `DEVICES`. Un 3ᵉ appareil remplace celui utilisé le moins récemment ; l'appareil remplacé voit « Appareil déconnecté » au plus tard 5 minutes après (vidéos coupées). Réglages du projet Pages : liaison KV `DEVICES`, variable `ADMIN_EMAILS` (tes emails, non limités) et, si besoin, `MAX_DEVICES`. Sans liaison KV, la limite est désactivée.
- **Page d'administration** : `/__admin` (réservée aux `ADMIN_EMAILS`) liste les appareils et la référence de chaque abonné, avec des boutons pour retirer un appareil ou tout remettre à zéro.

### Protection contre la copie

Le navigateur d'un abonné ne reçoit que l'affichage. Le reste ne sort pas du serveur (Pages Functions) :

- **liste des spots et caméras** : `functions/_lib/cams.js`, envoyée à la page par `/api/data`, sans l'orientation des plages ;
- **prévisions et notes** : `functions/_lib/conditions.js` et `functions/_lib/surf.js` (règles de la note), servies par `/api/conditions` en 8 parties. Chaque partie est rechargée chez Open-Meteo au plus toutes les 3 h et gardée dans l'espace KV `DEVICES` ; si Open-Meteo ne répond pas, la dernière prévision est servie ;
- **fichiers du dépôt** (`scripts/`, `README.md`, `.github/`) : bloqués par `functions/_middleware.js` (adresses listées dans `_routes.json`).

**Marquage par abonné** (`functions/_lib/mark.js`) : chaque abonné a une référence de 8 caractères tirée de son email. Elle est affichée en bas de page, placée dans une balise `<meta>` et cachée dans les coordonnées des villes envoyées à la page (deux chiffres en plus, environ un mètre). Si une copie du site circule, colle un extrait (données, code ou texte) dans **Identifier une copie** sur `/__admin` : la page retrouve l'abonné d'où elle vient.

Limite : un abonné peut toujours enregistrer ce que son navigateur affiche (vidéos, notes du moment). Ce qu'il ne peut pas emporter, c'est la façon de calculer les notes et de mettre la liste à jour.

### La page

- **Meilleurs spots** (en haut) : les 6 spots de surf les mieux notés aujourd'hui, demain ou ce week-end, avec l'heure du meilleur créneau en journée. Cliquer sur un spot y amène. Le menu à côté du titre limite le classement à **un département** ou à un **rayon autour de ta position** (30, 50, 100 ou 200 km, le navigateur demande l'autorisation ; la position n'est ni enregistrée ni envoyée). Le choix est mémorisé.
- **Météo du jour** à côté du nom de chaque ville (symbole, température de l'air mini / maxi), et pour chaque jour dans la frise.
- **Un bloc par ville** : sous le nom, une frise sur 7 jours (6h, 9h, 12h, 15h, 18h) avec la note sur 5, la houle (hauteur, période, direction), le vent, les rafales et la marée (courbe, heures de pleine et basse mer, coefficient). Les heures de nuit sont assombries, les heures passées estompées.
- **Couleur de la note** : du gris (0, flat) à l'or (5).
- **Couleur du vent** selon sa force : vert vif sous 10 km/h, vert clair de 10 à 18, orange de 18 à 28, rouge au-delà. La flèche donne sa direction, le survol (ou l'étiquette dans les meilleurs spots) dit s'il est offshore, side-shore ou onshore ; la direction compte aussi dans la note. Plus le chiffre est gras, plus le vent est fort.
- Sous la frise : les caméras vidéo (LIVE d'abord, puis REPLAY), les **photos panoramiques** dans un menu déroulant, et la liste des caméras **en maintenance ou sans lecteur**.
- Sous les caméras, des liens vers la page **surf-forecast** du spot et la recherche **Surfline**, pour comparer avec leurs notes.
- **Zones** : les pastilles en haut. La dernière zone choisie est mémorisée.
- **🗺 Cartes vent** (deuxième pastille) : carte animée [Windy](https://www.windy.com/) du vent, des rafales (modèle AROME de Météo-France), des vagues, de la houle primaire ou secondaire (« Houle 2 », modèle ECMWF), centrée sur la France ou une côte. Les traits animés montrent la direction ; toucher la mer affiche hauteur, période et direction (Windy n'a pas de carte de la période seule).
- **📍 Spots** (troisième pastille) : carte de France de tous les spots (`lib/spotmap.js`, fond OpenStreetMap, affichage Leaflet chargé à l'ouverture de l'onglet), colorés selon leur note aujourd'hui, demain ou ce week-end. Toucher un spot affiche ses conditions et un bouton pour y aller ; des boutons cadrent une côte ou les environs de ta position.
- **Recherche** : tape un spot (« hossegor », « lacanau »…), les accents sont ignorés.
- **★** : ajoute la ville aux favoris (pastille « ★ Favoris »).
- **Lancer les vidéos** : lance toutes les vidéos de la zone affichée.
- **Auto** : lance automatiquement les vidéos qui apparaissent à l'écran.
- Les vidéos hors écran, ou quand l'onglet passe en arrière-plan, sont coupées pour économiser batterie et data.

Badges : **LIVE** = direct, **REPLAY** = dernière séquence enregistrée.

### Prévisions et note

Données [Open-Meteo](https://open-meteo.com/) (licence CC BY 4.0, gratuites, sans clé), chargées par le serveur du site (au plus toutes les 3 h) et gardées 1 h sur l'appareil (bouton « Actualiser » pour forcer, au plus toutes les 30 min côté serveur) :

- houle et marée : modèle marin Open-Meteo ;
- vent, rafales, température et ciel : modèle Météo-France (AROME/ARPEGE) sur les 4 premiers jours, puis le modèle par défaut d'Open-Meteo (ECMWF, DWD…) au-delà.

La **note sur 5** part de la hauteur de houle (idéal 1,5 à 2,5 m) corrigée par la période (moins de 7 s = mer du vent, 12 s et plus = bonne houle), puis par le vent : sans effet sous 5 km/h, onshore pénalisant dès 10 km/h et très pénalisant au-delà de 18 km/h, offshore bon jusqu'à 25 km/h puis trop fort au-delà de 35 km/h. Réglages dans `functions/_lib/surf.js` (côté serveur).

Le **coefficient de marée** est calculé à Brest (amplitude × 100 / 6,1 m), corrigé de +4,1 % pour coller aux coefficients officiels du SHOM (écart d'environ 1 point). Il est masqué en Méditerranée et à La Réunion. Les **heures de marée** viennent d'un modèle global : compter ±1 h, ne pas s'en servir pour la navigation.

### Sur le téléphone

- **iPhone (Safari)** : bouton Partager → « Sur l'écran d'accueil ».
- **Android (Chrome)** : menu ⋮ → « Ajouter à l'écran d'accueil » ou « Installer l'application ».

Le site s'ouvre alors en plein écran avec sa propre icône.

## Mise à jour de la liste des caméras

En ligne, une action GitHub (`.github/workflows/update-cams.yml`) régénère `functions/_lib/cams.js` chaque lundi et publie le changement s'il y en a un. On peut aussi la lancer à la main depuis l'onglet **Actions** du dépôt.

En local (Node 18 ou plus) :

```bash
node scripts/update-cams.mjs
```

Le script refuse d'écraser `functions/_lib/cams.js` s'il trouve beaucoup moins de caméras que la fois précédente (site indisponible, par exemple).

- Une nouvelle ville d'Aquitaine que le script ne sait pas classer : l'ajouter dans `AQUITAINE_TOWNS`.
- Une caméra hors littoral à écarter : l'ajouter dans `EXCLUDE`.
- Une caméra intégrée ailleurs avec le lecteur `pv.viewsurf.com` : l'ajouter dans `EXTRA`.
- **Caméras GoSurf** : table `GOSURF` (numéro de la caméra dans l'adresse gosurf.fr → ville, nom de la vue, caméras Viewsurf qu'elle remplace). Une ville nouvelle a besoin de sa zone dans `TOWN_ZONE`.
- Le lien **surf-forecast** de chaque ville : table `SURF_FORECAST` en haut de `lib/app.js` (nom de la page du spot sur surf-forecast.com).
- **Retirer** une ville entière : `DROP_TOWNS` ; une seule caméra : `DROP_VIEWS` (« Ville|Vue »).
- **Orientation d'une plage** (direction vers le large, en degrés : 270 = ouest) : `FACING`. Sans valeur, celle de la zone (`ZONE_FACING`) s'applique. C'est elle qui décide si le vent est offshore ou onshore.
- **Position d'une ville** (là où sont pris le vent et la houle) : `COORD_OVERRIDES`. Sinon le script cherche la ville avec le géocodage Open-Meteo.
- **Département** d'une ville : cherché sur geo.api.gouv.fr, ou fixé dans `DEP_OVERRIDES`. Pour appliquer un changement de `FACING`, `COORD_OVERRIDES`, `DEP_OVERRIDES` ou `NOT_SURF` sans relire tous les sites de caméras : `node scripts/update-cams.mjs --towns-only`.
- Une ville sur un lac, un étang ou un estuaire, à ne pas classer parmi les meilleurs spots : `NOT_SURF`.

L'icône se régénère avec `node scripts/make-icons.mjs`.
