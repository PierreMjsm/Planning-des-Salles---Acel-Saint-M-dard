# Les tests du logiciel

Ces tests ouvrent le logiciel réellement compilé dans un vrai navigateur et vérifient
qu'il fait ce qu'on attend. Ils tournent tout seuls, à chaque envoi sur GitHub, et
peuvent être lancés à la main :

    npm run test              # compile puis joue tout
    npm run test -- --vite    # réutilise la compilation précédente (plus rapide)

Si Vite n'est pas installé sur le poste, le lanceur se rabat sur esbuild : le code
testé reste le même.

## Ce que chaque fichier protège

| Fichier | Ce qu'il vérifie |
|---|---|
| `01-facturation.cjs` | Le calcul des relevés : heures × tarif, prix fixe des copropriétés, plusieurs salles, gratuités. |
| `02-ecrans.cjs` | Toutes les pages s'ouvrent et affichent les bonnes données, sans erreur JavaScript. |
| `03-paiements.cjs` | « Payé » coché une fois se voit partout ; le contrôle par période de deux mois. |
| `04-aide.cjs` | Les bulles explicatives et les phrases d'aide sont bien là, sur chaque page et chaque étiquette. |
| `05-calculs.mjs` | Les calculs purs, sans navigateur : tarifs, séries, créneaux libres, conventions, lecture des mails. |
| `06-parcours.cjs` | Un parcours complet : réserver, refuser un chevauchement, chercher, supprimer, annuler (Ctrl+Z), série, semaine type. |
| `07-deux-postes.cjs` | La synchronisation par le dossier partagé : ce que Katell saisit arrive chez Pierre, les écritures concurrentes sont refusées, les PDF s'archivent par année et par type. |
| `09-place-et-defilement.cjs` | La place que prend le planning dans la fenêtre (y compris quand on change la taille du texte) et la barre de défilement de gauche à droite. |
| `10-limites.cjs` | Saisies limites et pannes : champs vides, dates impossibles, accents, noms très longs, double-clic, prix à virgule ou négatifs, fichier de données absent, abîmé ou énorme, relevé à 0 €. |
| `11-recalcul.mjs` | Les montants recalculés à part et comparés à ceux du logiciel : 1 000 tirages sur le tarif appliqué, les quatre cas d'association, le prix fixe des copropriétés, un stage BAFA. |
| `08-exports-et-pages.cjs` | Les exports (Excel, agenda Outlook), le tableau de bord, les locataires, le suivi des conventions, l'historique, le Dossier, les mises en page d'impression. |

## La règle

Un test qui passe toujours est pire que pas de test. Chaque contrôle doit pouvoir
échouer : s'il saute parce qu'un bouton est introuvable, il doit le dire et compter
comme un échec, jamais passer en silence.
