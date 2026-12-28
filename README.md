<img src="extension/icons/logo-512.png" width="96" alt="Logo FreeKeep<3" align="right">

# FreeKeep<3

**Le bon prix d'un jeu en une recherche, et une alerte quand c'est le moment.**
Extension pour Chrome, Edge, Opera GX et Brave (Manifest V3). Aucun compte à créer.

| | Ce que tu y trouves |
|---|---|
| 🔎 **Recherche** | Tape un jeu : meilleur store officiel, meilleure clé (code promo compris), plus bas prix connu, et un verdict : achète ou attends |
| ⭐ **Mes jeux** | Les jeux que tu suis, ceux à acheter maintenant en tête, et ta liste de souhaits Steam en promo |
| 🏷️ **Pages Steam** | Le même résumé directement sur la page du jeu, au-dessus du bouton d'achat |
| 🎁 **Gratuits** | Jeux PC offerts à garder : Epic, Steam, GOG, Ubisoft, Amazon Prime, giveaways… |
| 🔥 **Promos** | PC, Switch et bundles, triés selon tes goûts, avec trois filtres : store, prix maximum, ordre |

## Installation

1. Télécharge le projet (**Code → Download ZIP**) et dézippe-le dans un dossier fixe, par exemple `Documents\FreeKeep` : le navigateur le relit à chaque démarrage.
2. Ouvre `chrome://extensions` (ou `edge://extensions`, `opera://extensions`) et active le **Mode développeur**.
3. Clique sur **Charger l'extension non empaquetée** et choisis le dossier **`extension/`**.
4. Épingle l'icône FreeKeep<3, puis suis le tutoriel qui s'ouvre.

- **Mise à jour** : le popup te prévient quand une nouvelle version est sur GitHub. Remplace le dossier `extension/`, puis clique sur ↻ sur la carte FreeKeep<3. Ton historique est conservé.
- **Accès aux sites** : seuls Epic et Steam sont demandés à l'installation. Les autres sont demandés pendant le tutoriel, selon tes choix. Si tu refuses, la source est simplement ignorée.
- **Sauvegarde** : Réglages → Sources & données → Exporter / Importer (réglages, jeux suivis, jeux récupérés, éléments masqués). L'import ajoute sans rien effacer.

## 🔎 Recherche et fiche prix

Ouvre le popup et tape un nom (flèches et Entrée marchent aussi). Ouvert depuis la page Steam d'un jeu, il montre directement sa fiche.

- **Verdict** : jugé sur les stores officiels, par rapport au plus bas connu. *C'est le moment* (à 5 % près du plus bas), *Bon prix* (à 25 % près), *Attends encore*, *Plein tarif*. Un record vieux de plus de 18 mois ne bloque pas une remise de 50 %.
- **Offres** : Steam (prix exact), une trentaine de stores officiels et de sites de clés en euros via [NEXARDA](https://www.nexarda.com), Epic et GOG via [CheapShark](https://www.cheapshark.com), annonces Dealabs en cours, et les bundles du moment qui contiennent le jeu.
- **Clés** : édition standard, Europe ou monde. Une clé beaucoup moins chère que toutes les autres est marquée « à vérifier » et n'est jamais présentée comme la meilleure. Marché gris : moins cher, sans garantie de l'éditeur.
- **Switch** : prix eShop et date de fin, clés et annonces Dealabs. Pas de plus bas historique.

## ⭐ Suivre un jeu

« Suivre ce jeu », puis : **au bon moment** (presque au plus bas connu), ou **à un prix choisi**. Tu peux compter les sites de clés ou non. Le prix Steam est relu à chaque vérification, les autres stores toutes les 6 h. Une seule alerte par baisse. 100 jeux au maximum.

## 🎁 Gratuits

- **Sources** : API Epic, recherche Steam (-100 %), catalogue GOG, [GamerPower](https://www.gamerpower.com), [LootScraper](https://feed.eikowagenknecht.com/lootscraper/) (Prime, GOG, Ubisoft, Humble, itch.io) et les jeux offerts postés sur [Dealabs](https://www.dealabs.com).
- **Écartés** : week-ends gratuits, démos, free-to-play, DLC, jeux mobiles, Twitch Drops et packs de contenu.
- **Récupérer** ouvre la page du store et repère l'ajout à ta bibliothèque. Le **clic automatique** sur « Obtenir » est expérimental et désactivé par défaut. Sur Epic, il ne valide que si le total est à 0 €. Les captchas restent à faire toi-même.
- **Amazon Prime** : coche « J'ai Amazon Prime » pour voir les jeux offerts aux abonnés (badge 👑). Ceux à activer sur Epic, GOG ou le Microsoft Store suivent tes stores ; les autres vont dans Amazon Games, Legacy Games ou Luna (cloud, donc non compté comme jeu à garder).

## 💻 Promos PC

Les **bonnes annonces** d'abord ; les vieux jeux, les avis moyens et les petites remises s'ajoutent d'un clic en bas du fil.

- **Tes goûts** : l'ordre tient compte des tags Steam qui reviennent dans tes jeux (possédés, suivis, souhaités). Rien n'est masqué à cause d'eux.

- **Ce qui compte** : les ventes (meilleures ventes Steam, votes Dealabs), la note Steam, l'âge du jeu, puis la remise et le plus bas historique.
- **La remise suit l'âge** : un jeu sorti cette année n'est jamais à -60 %, donc -27 % suffit la première année, -33 % la deuxième, -48 % jusqu'à 4 ans.
- **Une seule carte par jeu** : la moins chère devant, les autres offres en « Aussi : ». Le store officiel reste devant une clé.
- **Ce qui est gardé** : un **gros jeu** (29 $ ou plus, Metacritic 75+ ou Steam 80 %+) dès -60 %, une **💎 pépite** (Steam 90 %+, 3 000 avis) dès -70 %. Les seuils sont réglables.

| Source | Apport |
|---|---|
| Steam | Meilleures ventes en promo, prix officiels en euros, note, date de sortie, liste de souhaits |
| [CheapShark](https://www.cheapshark.com) | Promos sur 30+ stores officiels, notes Metacritic et Steam |
| GOG, EA | Promos officielles en euros |
| [Dealabs](https://www.dealabs.com) | Deals **hot** validés par la communauté et **erreurs de prix** |
| [NEXARDA](https://www.nexarda.com) | Pour chaque promo affichée : la meilleure clé parmi **35 sites** (G2A, Kinguin, Eneba, Gamivo, K4G, Instant Gaming…), code promo compris |
| Eneba, Instant Gaming | Leurs meilleures ventes de clés Steam, pour repérer une grosse affaire même sans promo officielle |

### 🔑 Sites de clés : sans compte

Coche « 🔑 Sites de clés » et c'est tout. Le badge **🔑 Clé** n'apparaît que si la clé est moins chère que la promo ; un clic ouvre l'offre, avec le code promo éventuel. Une clé n'a sa propre carte que si c'est une vraie affaire (-50 % ou plus, et nettement sous le prix Steam). Les sites de clés sont du marché gris : moins chers, mais sans garantie de l'éditeur.

## 📚 Bundles

- **Humble, Fanatical, Green Man Gaming, Digiphile** : contenu via [Barter.vg](https://barter.vg), gardés s'ils ont au moins 3 jeux bien notés sur Steam (2 à 6 selon le niveau).
- **Steam et GOG** : remise d'au moins 60 à 85 % sur la valeur du contenu.
- **IndieGala** : au moins 4 jeux et 70 à 85 % d'avis positifs. **itch.io** : 4 jeux et plus, 2,50 € le jeu au maximum.

## 🎮 Switch

- **eShop** : recherche et prix officiels de Nintendo Europe, en euros, avec la date de fin. Seuls les jeux bien classés dans les téléchargements sont gardés ; les jeux Nintendo dès -20 %.
- **Jeux en boîte** : deals Dealabs (Amazon, Fnac, Leclerc, Micromania…). Une promo valable dans un seul magasin n'est gardée que pour tes départements.
- **Clés** : Eneba, Kinguin et Instant Gaming (Europe), comparés au prix eShop.
- **Switch 2** : les jeux exclusifs Switch 2 n'apparaissent que si tu les demandes.

## Personnalisation

Le **tutoriel** se lance à l'installation (relançable depuis les réglages). Une question à la fois, une flèche te guide, et rien n'est coché d'avance : plateformes, stores, Amazon Prime, sites de clés, bibliothèques, alertes et accès aux sites.

Le reste se règle quand tu veux dans les **réglages** : bundles, genres à masquer (horreur, sport…), licences à bannir (LEGO, Mortal Kombat…), niveau d'exigence, fréquence, encart Steam.

<details>
<summary><b>Bibliothèques Steam et GOG</b> : via ta session, sans mot de passe</summary>

- **Steam** : FreeKeep<3 lit tes jeux et ta liste de souhaits via ta session `store.steampowered.com`, si tu es connecté dans ce navigateur. Sans session, un lien de profil public permet de lire la liste de souhaits. Resynchronisation toutes les 12 h, ou avec « Synchroniser ».
- **GOG** : même principe via ta session gog.com.
- **Ce que ça change** : les promos sur tes jeux sont masquées (sur tous les launchers), les jeux gratuits déjà possédés sont cochés « récupérés », et ta liste de souhaits remonte dès -20 % avec une alerte dès -50 %.
- **Autres stores** (Epic, Ubisoft, EA, Battle.net, Microsoft Store, Amazon) : pas de bibliothèque lisible sans ton compte. Un jeu est noté possédé quand sa page affiche « Dans la bibliothèque », ou quand tu cliques « Je l'ai ».
- Aucun identifiant n'est demandé ni enregistré. Tout est désactivable.

</details>

<details>
<summary><b>Genres</b> : comment le filtre décide</summary>

- Les genres viennent des tags et avertissements de contenu Steam, et des catégories de l'eShop pour la Switch. Sans données (Epic, Dealabs…), FreeKeep<3 se base sur le titre.
- **Hentai / sexe explicite** : seul l'avertissement Steam « contenu sexuel réservé aux adultes » compte, plus les tags Hentai et NSFW. Les jeux violents (GTA, Call of Duty…) ou avec de la nudité (The Witcher 3, Cyberpunk 2077…) restent visibles.
- Les licences bannies reconnaissent les variantes (« Hogwart's Legacy », « NBA 2K26 », « EA FC 27 »).
- La liste de souhaits ignore le filtre de genres, mais pas les licences bannies.

</details>

## Alertes et vérifications

- **Notifications** : jeu suivi au bon prix, nouveau jeu gratuit, rappel à moins de 24 h de la fin, liste de souhaits à -50 %, et si tu l'actives, les **grosses affaires du moment** (erreur de prix, chute soudaine, plus bas historique à -75 %, deal hot à -60 %, jeu Nintendo à -40 %).
- **Fréquence** : toutes les 15 min par défaut, de 5 min à 24 h, en arrière-plan tant que le navigateur est ouvert. Une vérification se lance aussi au démarrage et à l'ouverture du popup si la dernière date de plus de 30 min.
- **État des sources** (Réglages → Sources & données) : ✔ nombre de résultats ou ✘ erreur pour chaque source, et un bouton « Vérifier maintenant ».
- **Source en panne** : elle est rappelée de moins en moins souvent (10 min, 20, 40… puis toutes les 6 h), et ses derniers prix restent affichés 24 h au plus.

## Limites connues

- **Prix en dollars** : CheapShark (Epic, Ubisoft, revendeurs) et GamerPower ne donnent que des dollars. La remise est appliquée au prix Steam en euros quand il est connu, sinon le prix est converti au taux BCE, précédé de « ≈ ».
- **Plus bas historique** : il vient de CheapShark, en dollars, ramené au prix en euros (« ≈ »). Il couvre les stores officiels, pas les clés, et peut dater d'une courte erreur de prix.
- **Clés PC** : quelques petits jeux manquent au catalogue NEXARDA. Dans le fil, les prix « clé » arrivent progressivement après l'installation, et le 🏆 plus bas d'une clé n'apparaît qu'après un mois de suivi.
- **Sans source publique** : G2A, Battle.net et le Microsoft Store ne sont vus que via Dealabs. Amazon Prime n'a pas d'API : il peut manquer des jeux, surtout sur Luna.
- **Dealabs** : un deal peut avoir expiré même s'il est encore listé. Une annonce au titre ambigu n'est pas reconnue comme un jeu que tu possèdes.
- **Bundles** : le prix de Digiphile et de certains Fanatical n'est pas connu ; seul le contenu est comparé.
- **Récupération itch.io et IndieGala** : reconnue d'après les textes de leurs pages, pas encore essayée avec un compte connecté.
- **Sites qui changent** : les pages et API utilisées peuvent changer. La source passe alors en ✘ dans l'État des sources, sans bloquer le reste.
- Navigateur fermé, pas de vérification : la suivante se fait au redémarrage.

## Développement

```bash
npm test            # 125 tests unitaires (Node 24), aussi lancés par GitHub à chaque envoi
npm run test:edge   # tutoriel, réglages et popup dans un vrai Edge (Windows), profil jetable
```

Une partie des tests rejoue des réponses relevées sur les vrais sites (novembre 2026). Les tests ne prouvent pas que ces sites répondent toujours de la même façon.

<details>
<summary><b>Structure du code</b></summary>

```
extension/
├── background.js          service worker : vérifications, notifications, badge, messages
├── popup/                 popup.js (recherche, mes jeux), sheet.js (fiche), feed.js (promos), free.js (gratuits)
├── options/               réglages
├── onboarding/            tutoriel : steps.js (questions), flow.js (ordre), guide.js (flèche)
├── ui/                    composants partagés (tutoriel + réglages)
├── content/               claim.js (récupération assistée), steam-panel.js (encart sur les pages Steam)
├── icons/                 logo.svg (source) et icônes PNG
└── src/
    ├── config.js          stores, adresses des sources, réglages par défaut
    ├── compare.js         fiche prix : offres, plus bas connu, verdict, alerte
    ├── shelf.js           jeux suivis et fiches gardées
    ├── lanes.js           files d'attente : une requête à la fois par site fragile
    ├── refresh-deals.js   lecture des sources, avec cache pour ménager les sites
    ├── merge.js           fusion des jeux gratuits
    ├── deals.js           fusion des bons plans, chutes de prix, score, « exceptionnel »
    ├── selection.js       ce qui est montré d'abord (envie, note, âge, prix)
    ├── titles.js          comparaison des titres (doublons)
    ├── prefs.js, genres.js, keywords.js, levels.js, taste.js       personnalisation
    ├── health.js, access.js, claim.js, backup.js, update.js, store.js, util.js
    └── sources/
        ├── lookup                                                  recherche et fiche d'un jeu
        ├── epic, steam, gamerpower, lootscraper                    gratuits
        ├── wanted, cheapshark, steamstore, gog, ea, rates          promos PC, prix en euros
        ├── nexarda, pckeys                                         sites de clés PC
        ├── bundles, storebundles                                   bundles
        ├── eshop, switchkeys                                       Switch
        ├── dealabs, dealabspages                                   Dealabs
        └── steamlibrary, steamapps, steamsearch, goglibrary        bibliothèques, genres
tests/
├── unit.test.js           101 tests
├── background.test.js     24 tests : service worker dans un navigateur simulé
├── fixtures.js            réponses calquées sur les vraies API
└── e2e/edge.mjs           essai complet dans un vrai Edge
```

</details>

---

Données : Epic Games Store, Steam, GOG, EA, Nintendo eShop, [GamerPower](https://www.gamerpower.com), [LootScraper](https://feed.eikowagenknecht.com/lootscraper/), [CheapShark](https://www.cheapshark.com), [Barter.vg](https://barter.vg), [Dealabs](https://www.dealabs.com), [NEXARDA](https://www.nexarda.com), Eneba, Kinguin, Instant Gaming. FreeKeep<3 n'est affilié à aucun de ces services.
