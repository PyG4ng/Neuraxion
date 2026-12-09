# Dictionnaire des variables — contrat v1

D4 · P1 · #19. Ce document accompagne `contracts/features.yaml` et les trois demandes factices de `contracts/examples.json`.

## Décision de migration

La v1 contient **15 entrées brutes** : les 14 proposées dans le notebook 02 (D3, #18), plus `revol_bal` conservée pour que V2 reste utilisable. Aucune valeur dérivée n’est demandée au formulaire. Le contrat, l’API et le pipeline partagent les mêmes noms.

Les six ajouts sont `bc_open_to_buy`, `tot_hi_cred_lim`, `acc_open_past_24mths`, `percent_bc_gt_75`, `mo_sin_old_rev_tl_op` et `num_rev_tl_bal_gt_0`. Les six retraits sont `emp_length`, `verification_status`, `revol_util`, `open_acc`, `total_acc` et `delinq_2yrs`. Ce choix vise une représentation compacte ; il ne démontre ni l’inutilité des variables retirées ni une meilleure performance multivariée.

Les 7 entrées obligatoires sont `loan_amnt`, `annual_inc`, `dti`, `home_ownership`, `purpose`, `fico_range_low` et `revol_bal`. Les 8 autres sont facultatives. Dans l’API, une valeur facultative absente ou `null` devient manquante ; jamais zéro. Un zéro renseigné reste une observation. L’entraînement impute les manquants, avec des paramètres appris seulement sur 2007–2013.

## Périmètre et provenance

Les définitions, la cible, les exclusions et les périodes restent celles du contrat/protocole : prêts de 36 mois aux statuts terminés, développement 2007–2014, test 2015 réservé à l’évaluation finale. D3 n’a pas utilisé 2015 pour sélectionner les variables.

Source des données : colonnes homonymes du CSV Kaggle v3, lues par `src/data/loaders.py` selon le contrat. Les variables de dossier de crédit sont supposées disponibles lors de l’instruction de la demande. Le CSV et l’EDA seuls ne prouvent pas la date de chaque collecte : P2 a confirmé cette hypothèse pour cet usage dans la [revue du contrat v1](https://github.com/PyG4ng/Neuraxion/pull/66#pullrequestreview-6254663611). Aucun dernier FICO ni autre suivi futur du prêt n’est une entrée.

## Règles des bornes et des types

Les bornes v0 des variables conservées restent inchangées. Ce sont des règles de saisie du prototype, pas les minimums et maximums mesurés dans les données, ni une instruction de supprimer les prêts historiques qui les dépassent.

Les nouveaux montants, comptes et mois ont une borne basse de zéro et une borne haute de saisie. Les plafonds ne sont pas des maxima empiriques : ils dépassent les valeurs observées sur les prêts de 2007 à 2014. Le schéma interdit aussi les nombres non finis et encadre les entiers exactement représentables. La part de cartes est bornée sémantiquement à 100 %. Les champs integer exigent un entier JSON : ni texte numérique ni nombre décimal.

Les unités monétaires sont explicitement `dollars` ou `dollars par an`. T2 les reconnaît via le contrat et peut appliquer log1p aux deux nouveaux montants sans changement du code de P2.

## Variables du contrat

| Variable | Définition | Type / unité | Saisie | Bornes ou modalités | Source | Décision |
|---|---|---|---|---|---|---|
| `loan_amnt` | Montant du prêt publié. | numeric / dollars | Obligatoire | 500 à 35000 | S2 | Conservée : entrée brute du ratio V2 et du preset faible. Le montant publié peut avoir été ajusté par la plateforme ; la correspondance avec le montant demandé relève de l’hypothèse métier du projet. |
| `annual_inc` | Revenu annuel déclaré. | numeric / dollars par an | Obligatoire | 1000 à 10000000 | S1 | Conservée : information de revenu et dénominateur des deux ratios V2. |
| `dti` | Mensualités de dette hors immobilier et prêt demandé, rapportées au revenu mensuel, en pourcentage. | numeric / pourcentage | Obligatoire | 0 à 100 | S1 | Conservée : charge relative, distincte du revenu et du montant. |
| `home_ownership` | Code du statut de logement déclaré. | categorical / code | Obligatoire | RENT, MORTGAGE, OWN, OTHER, NONE, ANY | S2 | Conservée : famille catégorielle complémentaire. NONE et ANY sont des codes historiques observés sur le développement ; ils ne sont pas assimilés à OWN ni remplacés silencieusement. |
| `purpose` | Catégorie de l’objet du prêt. | categorical / code | Obligatoire | debt_consolidation, credit_card, home_improvement, major_purchase, small_business, car, medical, moving, vacation, house, wedding, renewable_energy, educational, other | S1 | Conservée : signal catégoriel ; les modalités rares sont traitées dans T2 sur l’entraînement seulement. |
| `fico_range_low` | Borne basse de la tranche FICO à l’octroi. | integer / points | Obligatoire | 300 à 850 | S2 | Conservée : score de crédit. La borne haute est quasi redondante, mais pas exactement égale à la borne basse +4 pour tous les prêts. |
| `revol_bal` | Encours total du crédit renouvelable. | numeric / dollars | Obligatoire | 0 à 5000000 | S2 | Conservée provisoirement en plus des 14 entrées proposées par D3 : V2 exige cette donnée pour revol_bal_to_income. Son retrait nécessiterait de modifier le protocole et le pipeline de P2 ; cette option est différée. |
| `inq_last_6mths` | Demandes de crédit sur six mois, hors auto et immobilier. | integer / demandes | Facultative | 0 à 40 | S2 | Conservée, désormais facultative : quelques valeurs historiques manquent ; une absence n’est pas zéro demande. |
| `mort_acc` | Nombre de comptes de crédit immobilier. | integer / comptes | Facultative | 0 à 50 | S1 | Conservée, désormais facultative : absence historique dans les premières années. Le champ ne signifie pas uniquement crédits encore en cours. |
| `bc_open_to_buy` | Crédit encore disponible sur les cartes renouvelables. | numeric / dollars | Facultative | 0 à 5 000 000 | S1 | Ajoutée : famille de la réserve disponible ; imputation et indicateur à comparer, sans transformer un manquant en zéro. |
| `tot_hi_cred_lim` | Plafond total de crédit. | numeric / dollars | Facultative | 0 à 10 000 000 | S1 | Ajoutée : représente une famille corrélée aux encours totaux ; les absences historiques limitent la comparaison des AUC. |
| `acc_open_past_24mths` | Comptes ouverts sur les vingt-quatre derniers mois. | integer / comptes | Facultative | 0 à 100 | S1 | Ajoutée : mesure les ouvertures récentes, distinctes des demandes de crédit. |
| `percent_bc_gt_75` | Part des cartes dépassant 75 % d’utilisation. | numeric / pourcentage | Facultative | 0 à 100 | S1 | Ajoutée : remplace revol_util dans la proposition compacte. La valeur est exprimée de 0 à 100 et non de 0 à 1. |
| `mo_sin_old_rev_tl_op` | Mois depuis l’ouverture du plus ancien compte renouvelable. | integer / mois | Facultative | 0 à 1 200 | S1 | Ajoutée : ancienneté déjà numérique, sans demander une date brute absente des types de l’API. |
| `num_rev_tl_bal_gt_0` | Comptes renouvelables dont le solde est positif. | integer / comptes | Facultative | 0 à 100 | S3 | Ajoutée : alternative aux comptes globaux ; n’est pas synonyme de toutes les lignes de crédit ouvertes. |

## Variables calculées et alternatives écartées

`loan_amnt_to_income` = `loan_amnt / annual_inc` et `revol_bal_to_income` = `revol_bal / annual_inc` restent dans V2. Un revenu non positif ou manquant produit un ratio manquant. Les conserver dans le pipeline évite une saisie redondante et garantit la même transformation à l’entraînement et à la prédiction.

D3 proposait le retrait de `revol_bal` : il est différé pour conserver les deux ratios actuels sans modifier la responsabilité de P2. Le garder ne signifie pas que son gain a été établi. La suppression de ce ratio ou de cette entrée est une autre variante à faire valider, pas une modification silencieuse.

`emp_length` et `delinq_2yrs` ne sont pas retenues dans cette liste compacte, mais leur faible association univariée n’exclut pas des interactions. `verification_status` dépend aussi du processus de la plateforme. `revol_util` est remplacée par une mesure différente, la part des cartes très utilisées. `open_acc` et `total_acc` sont remplacées par une information plus ciblée sur le renouvelable. L’audit D3 conserve les diagnostics et les alternatives.

`earliest_cr_line` et l’ancienneté dérivée `credit_age` ne sont pas ajoutées : le formulaire n’a pas de type date et une ancienneté numérique est déjà retenue. La borne FICO haute n’est pas ajoutée. Ni référence grade/taux, ni `installment`, ni remboursement futur, identifiant ou texte libre ne sont des entrées.

`home_ownership` conserve les codes bruts RENT, MORTGAGE, OWN, OTHER, NONE et ANY, présents dans le développement 2007–2014. Le contrôle réel a trouvé ANY en 2014 alors que le train ne le montrait pas. La liste du formulaire accepte ce code sans apprendre de paramètre à partir de la validation : les modalités et regroupements du modèle restent ajustés sur le train. Aucun rapprochement automatique avec OTHER n’est appliqué. Les modalités rares sont regroupées dans T2 à partir du train ; T1 traite une modalité inconnue par une ligne one-hot nulle.

## Exemples et formulaire

Les trois profils sont des demandes factices illustratives. Les noms prudent/moyen/risque ne garantissent pas un ordre des probabilités du futur modèle. Chaque profil contient les 15 clés pour faciliter le remplissage ; huit champs peuvent aussi être omis ou envoyés à null. Une demande v0 avec ses anciens champs est refusée : les clients doivent relire GET /schema après le redémarrage.

Le formulaire est généré depuis GET /schema par `src/ui/src/schema.js` et `FieldInput.jsx`. Aucun nom de champ n’est à ajouter dans React. Le mode simulé (`dev:mock`) utilise son propre schéma d’illustration à quatre champs ; il ne suit ni v0 ni v1. Vérifier la migration avec l’API réelle.

## Passage des données et du modèle à v1

Une modification du seul YAML ne met à jour ni les fichiers locaux ni le champion. Faire cette migration dans un environnement dédié, avec sauvegarde, après validation de P2 et coordination avec P3. Aucune suppression de table ni de fichier existant n’est exécutée par #19.

1. Conserver un checkout v0 et sauvegarder le dossier processed ainsi que training_loans. Le notebook D3 conserve des sorties associées au contrat v0 dont l’empreinte est publiée dans sa première cellule ; le checkout de #18 permet leur reproduction exacte.
2. Arrêter les entraînements et l’ingestion concurrents. Préparer un nouveau dossier DATA_DIR avec le CSV v3 dans raw/ ; l’ingestion refuse de réécrire des Parquet existants dont le contenu diffère. Ne pas contourner ce refus par un écrasement automatique.
3. Utiliser une base dédiée vide pour valider la v1. Pour migrer la base courante, préparer avec son responsable une sauvegarde et une mise à l’écart de l’ancienne table avant de la recharger ; load_training_frame rejette à juste titre un contenu différent même à effectif identique. Un simple POST /train sur la table v0 ne suffit pas.
4. Relancer `python -m src.data.ingest` avec le nouveau DATA_DIR et la configuration PostgreSQL dédiée, puis vérifier que training_loans s’arrête avant 2015 et contient les 15 entrées. Le fichier test.parquet peut être préparé par l’ingestion mais ses résultats ne doivent pas être consultés pour choisir la configuration.
5. Redémarrer l’API pour publier le schéma v1. P3 relance un entraînement explicite via POST /train ou son flux bootstrap après gestion de l’ancien champion. Un bootstrap qui ne fait rien parce qu’un champion v0 existe encore ne migre pas ce modèle. Les noms de variables différents rendent l’ancien champion incompatible : attendre le modèle v1, ne pas annoncer une prédiction opérationnelle avant.
6. Vérifier GET /schema, l’acceptation des trois exemples, les valeurs facultatives et la version du modèle servi. Refaire les comparaisons prévues au protocole avant le choix final. Ne pas réutiliser les performances des modèles v0 comme performances v1.

### Cas Docker Compose

Avec le démarrage automatique, un volume de données encore en v0 peut bloquer le backend dès l’ingestion : les Parquet produits pour v1 diffèrent et ne remplacent pas les anciens. Pour un essai, démarrer une instance isolée avec de nouveaux volumes (utiliser un nom de projet Compose distinct et des ports hôtes libres). Vérifier que les fichiers et les bases utilisés sont bien ceux de cette instance. Pour un déploiement existant, sauvegarder les Parquet, la base et les artefacts MLflow, puis coordonner la migration et valider le nouveau champion avec P3. Ne pas supprimer les volumes existants pour rendre le démarrage possible.

## Sources des définitions

- S1 : [documentation du jeu LendingClub dans creditmodel](https://search.r-project.org/CRAN/refmans/creditmodel/html/lendingclub.html), définitions du dossier de crédit et du revenu. Source documentaire secondaire ; son échantillon 2018 n’est pas le corpus d’analyse de ce projet.
- S2 : [dictionnaire LendingClub reproduit par hml230](https://github.com/hml230/loan-default-risks-analysis/blob/main/data_dict.md), définitions du montant, FICO, demandes et encours. Source documentaire secondaire ; aucune donnée de ce dépôt n’est importée.
- S3 : [dictionnaire kaggle-loans](https://github.com/kaloyan-iliev/kaggle-loans/blob/main/docs/data_dictionary.md), définition du nombre de comptes renouvelables avec solde positif. Source documentaire secondaire.
- [Corpus Kaggle version 3](https://www.kaggle.com/datasets/wordsforthewise/lending-club/versions/3), référence du téléchargement figé dans `src/data/download.py`. La page n’a pas fourni de texte lisible au contrôle ; les résultats D3 viennent du CSV local, pas de cette page.
- `notebooks/02_eda_variables_fuites.ipynb` : qualité, manquants par année, relations et exclusions, sur 2007–2014. Les décisions de v1 et les bornes de saisie sont des choix documentés du projet, pas une règle externe déduite des dictionnaires.
