// @ts-check
/**
 * Un mot précis a sa ligne précise : « petits pois » n'est pas « légumes », « Kiri » n'est pas « fromage frais ». Généré, jamais écrit de tête :
 * chaque valeur vient de la table officielle Ciqual 2025 de l'Anses (son numéro de ligne), d'un mélange de ses lignes (« r… »), ou de la
 * médiane des étiquettes de vrais produits vendus en France (« m56 » : 56 étiquettes, Open Food Facts). Un test les recalcule.
 * Une ligne : aliment de la table | mot écrit | nom affiché (« * » : nom propre) | kcal | protéines | glucides | lipides, pour 100 g | source | portion à elle.
 */
export const LINES = `poulet|volaille|Volaille|167|27.3|0|6.4|36900
boeuf|brochette de boeuf|Brochette de bœuf|136|21.9|0.3|5.2|25585
boeuf|entrecote|Entrecôte|198|25.5|0|10.7|6100
boeuf|bavette|Bavette|162|25|0|6.9|6211
boeuf|rumsteck|Rumsteck|138|29|0|2.1|6207
boeuf|faux filet|Faux-filet|182|27.1|0|8.2|6110
boeuf|onglet|Onglet|171|23|0|8.8|6205
boeuf|rosbif|Rosbif|126|24.1|0.3|3.2|6210
boeuf|roti de boeuf|Rôti de bœuf|126|24.1|0.3|3.2|6210
porc|cote de porc|Côte de porc|211|29.6|0|10.3|28101
porc|filet mignon|Filet mignon|168|26.1|0|7.1|28203
porc|roti de porc|Rôti de porc|163|30.5|0.7|4.3|28301
porc|echine|Échine de porc|295|26.2|0|21.2|28451
porc|travers de porc|Travers de porc|332|23.1|0|26.6|28401
lardons|bacon|Bacon|125|22|0.6|3.4|m174
jambon-cru|jambon de bayonne|Jambon de Bayonne|243|28|4.5|12.6|28811
saucisse|andouillette|Andouillette|301|24.5|0.5|22.3|8551
saucisse|boudin|Boudin|238|11.3|4.6|19.4|8705
saucisse|merguez|Merguez|283|19.8|1.8|21.8|30155
saucisse|chipolata|Chipolata|283|18.8|0.8|22.4|30005
saucisson|chorizo|Chorizo|425|23.5|1.2|36.1|30315
saucisson|charcuterie|Charcuterie|241|18.6|1.9|17.5|30900
canard|magret|Magret de canard|188|26.7|0|9.1|36205
canard|magret de canard|Magret de canard|188|26.7|0|9.1|36205
canard|aiguillette de canard|Aiguillette de canard|188|26.7|0|9.1|36205
canard|confit de canard|Confit de canard|273|25.7|0.1|18.8|8110
agneau|gigot|Gigot d'agneau|174|27.6|0|7.1|21518
agneau|gigot d agneau|Gigot d'agneau|174|27.6|0|7.1|21518
veau|lapin|Lapin|167|20.5|0.5|9.2|34002
veau|escalope de veau|Escalope de veau|147|31|0|2.5|6520
veau|roti de veau|Rôti de veau|143|28.1|0|3.4|6551
veau|cote de veau|Côte de veau|156|25.1|0|6.2|6511
veau|foie de veau|Foie de veau|140|19|9.2|3|40107
cordon-bleu|escalope panee|Escalope panée|271|22.9|12.6|14.1|25173
cordon-bleu|poulet pane|Poulet pané|250|15.6|19.4|11.6|36027
cordon-bleu|poulet frit|Poulet frit|250|15.6|19.4|11.6|36027
tartare|carpaccio|Carpaccio de bœuf|271|15.2|0.6|23|25538
terrine|rillettes|Rillettes|413|16.7|0.1|38.3|8001
terrine|foie gras|Foie gras|488|6.9|2.2|50.1|8331
poisson-gras|truite|Truite|183|26.6|0|8.5|27006
poisson-gras|hareng|Hareng|193|21.6|1|11.4|26014
poisson-gras|espadon|Espadon|266|28.7|0|16.9|26093
poisson-gras|thon frais|Thon frais|136|29.9|0|1.8|26041
poisson-gras|steak de thon|Steak de thon|136|29.9|0|1.8|26041
poisson-gras|thon mi cuit|Thon mi-cuit|136|29.9|0|1.8|26041
poisson-gras|maquereau frais|Maquereau|228|21.5|0|15.8|26019
sardines|maquereau|Maquereau|228|21.5|0|15.8|26019
poisson-blanc|cabillaud|Cabillaud|100|23.3|0|0.8|25997
poisson-blanc|dos de cabillaud|Dos de cabillaud|100|23.3|0|0.8|25997
poisson-blanc|colin|Colin|98|24.4|0|0.2|26192
poisson-blanc|merlu|Merlu|112|21.2|0|3|26120
poisson-blanc|lieu|Lieu|98|24.4|0|0.2|26192
poisson-blanc|poisson|Poisson|142|22.5|0.3|5.6|26140
poisson-blanc|sole|Sole|94|23.6|0|0.2|26248
poisson-blanc|dorade|Dorade|127|22.9|1.4|3.3|26222
poisson-blanc|bar|Bar|151|22.2|1|6.5|27030
crevettes|fruits de mer|Fruits de mer|103|19.5|2.5|1.7|10043
crevettes|moule|Moules|108|17.2|5.1|2.1|10013
crevettes|calamar|Calamar|149|32.5|1.6|1.4|10037
crevettes|poulpe|Poulpe|156|29.8|4.4|2.1|10079
crevettes|langoustine|Langoustines|93|20.9|0|1|10044
crevettes|crabe|Crabe|124|19.5|1.8|4.3|10025
crevettes|homard|Homard|91|19.6|0.1|1.3|10009
crevettes|huitre|Huîtres|67|8.6|3.9|1.9|10011
crevettes|saint jacques|Saint-Jacques|110|20.2|3.2|1.8|10004
crevettes|noix de saint jacques|Noix de Saint-Jacques|110|20.2|3.2|1.8|10004
oeuf|oeuf dur|Œuf dur|134|13.5|0.5|8.6|22010
oeuf|oeuf au plat|Œuf au plat|157|14.6|1.4|10.4|22505
oeuf|oeuf brouille|Œuf brouillé|167|11.9|0.4|13|22502
oeuf|oeuf a la coque|Œuf à la coque|142|12.2|1.1|9.8|22014
oeuf|oeuf poche|Œuf poché|139|12.5|0.9|9.5|22011
tofu|tempeh|Tempeh|157|17.6|7.9|4.7|20917
tofu|seitan|Seitan|134|20.6|6.7|2.5|25598
steak-vegetal|steak de soja|Steak de soja|252|17|8.5|14.7|20914
fromage-blanc|faisselle|Faisselle|84|4.4|3.4|5.5|19641
fromage-blanc|petit suisse|Petit suisse|137|9|2.6|9.9|19666
skyr|hipro|Yaourt protéiné|58|9.3|5|0.4|m91
skyr|yaourt hp|Yaourt protéiné|58|9.3|5|0.4|m91
skyr|yaourt proteine|Yaourt protéiné|58|9.3|5|0.4|m91
skyr|yaourt hyperproteine|Yaourt protéiné|58|9.3|5|0.4|m91
yaourt-fruits|yaourt a boire|Yaourt à boire|66|3.1|10.7|0.9|19508
yaourt-fruits|creme dessert|Crème dessert|138|3.4|17.4|5.8|39230
yaourt-fruits|danette|*Danette|122|3.3|19.9|3.1|m83
yaourt-fruits|liegeois|Liégeois|139|3|16.1|6.5|19681
lait|kefir|Kéfir|61|3.1|4.5|3.4|19865
lait|lait fermente|Lait fermenté|36|3.3|3.9|0.5|19801
lait|lait ribot|Lait ribot|36|3.3|3.9|0.5|19801
lait-vegetal|lait d amande|Boisson à l'amande|36|1.1|0.7|3.2|18111
lait-vegetal|lait amande|Boisson à l'amande|36|1.1|0.7|3.2|18111
lait-vegetal|boisson amande|Boisson à l'amande|36|1.1|0.7|3.2|18111
lait-vegetal|lait d avoine|Boisson à l'avoine|41|0.2|7.8|1.1|18899
lait-vegetal|boisson avoine|Boisson à l'avoine|41|0.2|7.8|1.1|18899
lait-vegetal|lait de riz|Boisson au riz|52|0.2|10.8|1|18904
fromage|fromage|Fromage|324|20.6|0.7|26.3|12999
fromage|fromage rape|Fromage râpé|368|27.1|0.6|28.2|12118
fromage|comte|Comté|413|27.2|0|33.8|12110
fromage|gruyere|Gruyère|408|25.8|0.8|33.5|12114
fromage|cheddar|Cheddar|399|24.2|1.2|32.6|12726
fromage|parmesan|Parmesan|411|30.5|1.1|31|12120
fromage|tomme|Tomme|364|21.1|3.4|29.4|12758
fromage|beaufort|Beaufort|404|26.1|0.7|33|12105
fromage-pate-molle|brie|Brie|345|17.3|0.7|30.4|12020
fromage-pate-molle|coulommiers|Coulommiers|280|18.4|0|23|12010
fromage-pate-molle|roquefort|Roquefort|384|19.1|0|33.9|12500
fromage-pate-molle|reblochon|Reblochon|322|19.9|0|26.9|12045
fromage-pate-molle|munster|Munster|324|20|0.7|26.8|12039
fromage-pate-molle|fromage bleu|Bleu d'Auvergne|342|20.2|0|29|12521
fromage-pate-molle|bleu d auvergne|Bleu d'Auvergne|342|20.2|0|29|12521
fromage-pate-molle|saint nectaire|Saint-Nectaire|360|21.8|1.2|29.8|12751
chevre|crottin|Crottin de Chavignol|318|20.3|1.3|25.8|12834
chevre|chevre frais|Chèvre frais|194|11.7|2.5|15.2|12805
fromage-frais|mascarpone|Mascarpone|369|5.9|3.1|37|19584
fromage-frais|saint moret|*Saint-Môret|205|8.3|3|17.8|m39
fromage-frais|st moret|*Saint-Môret|205|8.3|3|17.8|m39
fromage-frais|philadelphia|*Philadelphia|225|5.4|4.3|21|m31
fromage-frais|boursin|*Boursin ail et fines herbes|395|8|3|39|m19
fromage-frais|kiri|*Kiri|301|9|2|29|m63
fromage-frais|vache qui rit|*Vache qui rit|230|11|6.1|18|m88
fromage-frais|babybel|*Babybel|295|22|0.1|23|m60
fromage-frais|ricotta|Ricotta|150|8|5|9.3|m340
mozzarella|burrata|Burrata|259|10.6|0.9|23.4|12072
beurre|margarine|Margarine|650|0|0.1|72.1|16590
creme|creme liquide|Crème liquide|293|2.2|3.7|30|19417
creme|creme legere|Crème légère|162|2.6|4.5|14.4|19431
creme|lait de coco|Lait de coco|199|1.9|4.3|19.2|18041
riz|riz basmati|Riz basmati|148|3.2|32.9|0.4|9125
riz|riz complet|Riz complet|187|4.1|37.6|1.8|9103
riz|riz thai|Riz thaï|143|2.5|31.4|0.8|9124
pates|ravioli|Ravioli|198|8|25.6|6.5|25216
pates|gnocchi|Gnocchi|178|5|34.1|2|25510
pates|pates completes|Pâtes complètes|179|7.9|31.3|1.4|9871
semoule|polenta|Polenta|76|1.4|16.9|0.1|9615
boulgour|ble|Blé|153|5.8|28.2|1.1|9081
boulgour|ebly|Blé|153|5.8|28.2|1.1|9081
boulgour|orge|Orge perlé|119|2.4|24.4|0.4|9322
pommes-sautees|potatoes|Potatoes|175|3.2|25.3|5.8|4025
pommes-sautees|rosti|Rösti|182|2.4|22.5|8.3|4039
pommes-sautees|pommes noisettes|Pommes noisettes|191|2.8|28.4|6.6|4035
lentilles|lentilles corail|Lentilles corail|123|10.6|15|0.5|20589
lentilles|pois casses|Pois cassés|129|8.6|16.3|1.5|20506
lentilles|dahl|Dahl|126|4.9|14|4.1|m83
lentilles|dal|Dahl|126|4.9|14|4.1|m83
haricots-rouges|haricots blancs|Haricots blancs|112|6.8|12|1.1|20502
haricots-rouges|feve|Fèves|83|8.1|9.3|0.8|20500
haricots-rouges|flageolet|Flageolets|112|6.8|12|1.1|20513
pain|pain de campagne|Pain de campagne|253|8.2|50|1.3|7100
pain|pain aux cereales|Pain aux céréales|269|10.5|46.9|3.2|7255
pain|pain de seigle|Pain de seigle|260|9.1|51.5|1|7125
pain|pain au levain|Pain au levain|261|8.1|53.1|1.3|7002
pain|pain pita|Pain pita|249|8.2|48.8|1.5|7180
pain|pita|Pain pita|249|8.2|48.8|1.5|7180
pain|pain aux noix|Pain aux noix|312|9.6|45.5|9.4|m106
pain-complet|pain de mie complet|Pain de mie complet|257|8|41.8|4.1|7111
pain-complet|pain proteine|Pain protéiné|270|22|11|13.1|m29
pain-de-mie|muffin anglais|Muffin anglais|228|9.9|42.5|1.1|7257
pain-de-mie|pain burger|Pain burger|283|9|47.2|4.9|7259
pain-de-mie|pain a burger|Pain burger|283|9|47.2|4.9|7259
pain-de-mie|bun|Pain burger|283|9|47.2|4.9|7259
naan|cheese naan|Naan au fromage|274|8.2|36|9|m11
naan|naan fromage|Naan au fromage|274|8.2|36|9|m11
biscotte|crouton|Croûtons|459|10.1|62.4|17.9|7432
biscotte|wasa|*Wasa|338|9.8|60|4.1|m84
biscotte|krisprolls|*Krisprolls|408|10|69.5|9|m64
avoine|son d avoine|Son d'avoine|361|16.8|50.6|6.5|9640
cereales|muesli|Muesli|433|8.9|63.4|14.3|32004
cereales|granola|Granola|440|10.4|56|17.1|m1429
cereales|corn flakes|Corn flakes|368|6.9|80|1|32005
cereales|special k|*Special K|379|9|79|1.5|m56
cereales|chocapic|*Chocapic|386|8.5|73.6|4.6|m99
croissant|viennoiserie|Viennoiserie|385|7.9|49|17|7600
croissant|croissant aux amandes|Croissant aux amandes|449|8.4|36.5|29.1|7650
pain-chocolat|pain aux raisins|Pain aux raisins|345|6.4|53.4|11.5|7720
pain-chocolat|chausson aux pommes|Chausson aux pommes|360|4.2|42.2|18.7|23480
brioche|pain au lait|Pain au lait|376|9.4|49|15.4|7710
brioche|pain perdu|Pain perdu|226|6|30.8|8.4|39236
crepe|pancake|Pancake|358|5.5|45.3|16.6|23827
crepe|blini|Blini|270|5.9|34.6|11.5|23805
galette-complete|galette sarrasin|Galette de sarrasin|161|5.8|30.5|1.7|23801
galette-complete|galette de sarrasin|Galette de sarrasin|161|5.8|30.5|1.7|23801
orange|pamplemousse|Pamplemousse|34|0.8|5.9|0.2|13040
orange|pomelo|Pomelo|34|0.8|5.9|0.2|13040
citron|jus de citron|Jus de citron|29|0.4|6.1|0.3|2028
citron|citron vert|Citron vert|39|1.1|3.1|0.1|13067
fruits-rouges|fraise|Fraises|35|0.6|6|0.2|13014
fruits-rouges|framboise|Framboises|48|1.2|5.8|0.8|13015
fruits-rouges|myrtille|Myrtilles|58|0.9|10.6|0.3|13028
fruits-rouges|cerise|Cerises|54|0.8|13|0.1|13008
fruits-rouges|mure|Mûres|46|1.1|6.5|0.7|13029
fruits-rouges|cassis|Cassis|70|1.4|9.7|0.4|13007
fruits-rouges|groseille|Groseilles|67|1.6|7.1|0.7|13019
fruit|poire|Poire|50|0.2|11.4|0.2|13397
fruit|peche|Pêche|38|0.9|7.5|0.2|13043
fruit|nectarine|Nectarine|50|0.7|11.3|0.2|13399
fruit|brugnon|Brugnon|50|0.7|11.3|0.2|13399
fruit|ananas|Ananas|52|0.2|11.7|0.2|13002
fruit|mangue|Mangue|71|0.6|14.3|0.2|13025
fruit|melon|Melon|60|1.1|14.8|0.2|13026
fruit|pasteque|Pastèque|35|0.7|8.3|0.2|13036
fruit|prune|Prune|52|0.7|9.9|0.3|13100
fruit|mirabelle|Mirabelles|75|0.6|18|0.2|13027
fruit|litchi|Litchis|78|1.1|16.1|0.2|13023
fruit|papaye|Papaye|40|0.8|8.5|0.1|13035
fruit|grenade|Grenade|81|1.4|14.3|1.2|13018
fruit|fruit de la passion|Fruit de la passion|102|2.1|10.9|3|13016
fruit|salade de fruits|Salade de fruits|79|0.6|18|0.2|13134
fruit|kaki|Kaki|66|0.9|14.3|0.1|13066
abricot|figue|Figue|68|1.2|13.5|0.2|13012
compote|compote de pomme|Compote de pomme|94|0.2|22.4|0.2|13212
avocat|guacamole|Guacamole|191|1.8|4.6|17.2|25620
fruits-secs|pruneaux|Pruneaux|229|1.6|55.4|0.4|13042
fruits-secs|pruneau|Pruneau|229|1.6|55.4|0.4|13042
fruits-secs|abricots secs|Abricots secs|239|2.9|59.1|0.5|13001
fruits-secs|abricot sec|Abricots secs|239|2.9|59.1|0.5|13001
fruits-secs|cranberries|Cranberries séchées|332|0.2|76.4|1|13178
fruits-secs|cranberries sechees|Cranberries séchées|332|0.2|76.4|1|13178
oleagineux|amande|Amandes|615|22.6|9.5|51.3|15000
oleagineux|noix|Noix|709|15.7|6.9|67.3|15005
oleagineux|noisette|Noisettes|632|17|7.2|56.9|15004
oleagineux|noix de cajou|Noix de cajou|618|20.5|21.3|48.1|15054
oleagineux|cajou|Noix de cajou|618|20.5|21.3|48.1|15054
oleagineux|pistache|Pistaches|631|21.7|14.9|51.6|15044
oleagineux|cacahuete|Cacahuètes|635|26.2|14.2|50.8|15002
oleagineux|noix de pecan|Noix de pécan|727|10.8|4.2|72|15026
oleagineux|noix du bresil|Noix du Brésil|701|16.4|4.2|67.1|15008
oleagineux|graines de chia|Graines de chia|454|19.5|7.7|30.7|15047
oleagineux|graines de courge|Graines de courge|618|35.6|5.4|49.1|15064
oleagineux|graines de tournesol|Graines de tournesol|653|25.1|10.1|55.5|15011
beurre-cacahuete|tahin|Tahin|631|20.3|13.8|53.4|15203
beurre-cacahuete|tahini|Tahini|631|20.3|13.8|53.4|15203
beurre-cacahuete|beurre d amande|Purée d'amandes|634|23|7.8|55|m164
beurre-cacahuete|puree d amande|Purée d'amandes|634|23|7.8|55|m164
olives|tapenade|Tapenade|229|1.9|3.3|21.9|11043
legumes|brocoli|Brocoli|30|3.2|1.8|0.6|20351
legumes|haricots verts|Haricots verts|29|2|3|0.2|20030
legumes|courgette|Courgettes|16|0.9|1.4|0.4|20021
legumes|epinard|Épinards|20|3.2|0.2|0.1|20027
legumes|chou|Chou|24|1|3|0.5|20015
legumes|carotte|Carottes|33|0.4|6.2|0.2|20353
legumes|poivron|Poivrons|33|1.1|5.4|0.3|19999
legumes|ratatouille|Ratatouille|57|1.2|5|3.1|25018
legumes|champignon|Champignons|38|4.4|4.5|0.6|20125
legumes|asperge|Asperges|21|2|1.7|0.3|20349
legumes|chou fleur|Chou-fleur|30|2.6|3.4|0.3|20312
legumes|aubergine|Aubergines|27|0.8|4.2|0.2|20002
legumes|poelee de legumes|Poêlée de légumes|32|1.5|4|0.5|20498
legumes|petits pois|Petits pois|61|5.8|4.7|0.9|20037
legumes|poireau|Poireaux|25|2.6|2.2|0.1|20327
legumes|endive|Endives|22|1.1|4.4|0.1|20316
legumes|betterave|Betterave|42|1.4|7.1|0.4|20003
legumes|oignon|Oignons|35|1.3|6.2|0.2|20035
legumes|celeri|Céleri|13|0.6|1.4|0.1|20354
legumes|fenouil|Fenouil|12|0.4|1.8|0.1|20356
legumes|navet|Navets|25|0.9|3.8|0.2|20033
legumes|potiron|Potiron|26|0.8|4.5|0.1|20096
legumes|potimarron|Potimarron|39|1.1|6.9|0.3|20357
legumes|courge|Courge|26|0.8|4.5|0.1|20096
legumes|butternut|Butternut|29|1.1|5.2|0.2|20292
legumes|blette|Blettes|11|0.7|1.2|0.2|20005
legumes|artichaut|Artichaut|33|2.5|1|0.3|20000
legumes|chou rouge|Chou rouge|32|1.3|5.1|0.1|20355
legumes|chou de bruxelles|Choux de Bruxelles|44|3.2|5.4|0.1|20309
legumes|haricots beurre|Haricots beurre|35|2.2|4.5|0.3|20318
legumes|haricots plats|Haricots plats|32|1.9|4.5|0.1|20269
legumes|panais|Panais|91|1.9|16.6|0.5|20325
legumes|pousses de soja|Pousses de soja|22|1.6|2.6|0.1|20029
legumes|germes de soja|Pousses de soja|22|1.6|2.6|0.1|20029
legumes|salsifis|Salsifis|68|2.7|12.3|0.2|20046
legumes|jardiniere|Jardinière de légumes|51|2.4|8.5|0.1|20267
legumes|julienne de legumes|Julienne de légumes|28|1.2|4.1|0.2|20265
salade|laitue|Laitue|15|1.4|1.2|0.2|20031
salade|roquette|Roquette|28|2.6|2.1|0.7|20217
salade|mache|Mâche|15|2|0.5|0.2|20099
salade|concombre|Concombre|17|0.7|2.9|0.1|20019
salade|crudite|Crudités|28|0.9|3.1|1.1|25616
salade|radis|Radis|11|0.9|1.5|0.2|20045
salade|cornichon|Cornichons|16|1.1|0.8|0.3|11004
salade|mesclun|Mesclun|22|2|2.5|0|20272
salade|jeunes pousses|Jeunes pousses|22|2|2.5|0|20272
tomate|tomates cerises|Tomates cerises|32|1.3|5.6|0.2|20172
tomate|tomate cerise|Tomate cerise|32|1.3|5.6|0.2|20172
soupe|bouillon|Bouillon|4.8|0.3|0.5|0.2|25948
soupe|soupe miso|Soupe miso|16|1.2|2.4|0.3|25972
soupe|soupe a l oignon|Soupe à l'oignon|61|1.6|4.3|3.8|25910
soupe|gaspacho|Gaspacho|40|0.8|3.2|2.3|25967
salade-composee|salade de riz|Salade de riz|127|5.1|16.1|4.3|25614
salade-composee|salade de thon|Salade de thon|117|9.2|8.1|4.7|25601
salade-composee|salade grecque|Salade grecque|82|2|1.4|7.1|26262
salade-composee|salade cesar|Salade César|151|8.1|4.9|10|25628
salade-composee|salade de pates|Salade de pâtes|119|4.4|13.7|4.8|25615
salade-composee|salade piemontaise|Salade piémontaise|130|4.5|8.9|8.3|25609
salade-composee|salade de quinoa|Salade de quinoa|158|4.6|16|7.6|m147
salade-composee|salade italienne|Salade italienne|178|7.2|11|10|m88
salade-composee|salade de poulet|Salade de poulet|158|7.1|12|7.6|m256
salade-composee|salade poulet|Salade de poulet|158|7.1|12|7.6|m256
pizza|pizza margherita|Pizza margherita|224|8.7|29.6|7.4|25404
pizza|pizza chorizo|Pizza chorizo|236|9.9|24.7|10.4|25462
pizza|pizza reine|Pizza reine|208|9.5|25.9|6.9|25548
pizza|pizza regina|Pizza regina|208|9.5|25.9|6.9|25548
pizza|pizza 4 fromages|Pizza 4 fromages|269|11.2|30.5|10.7|25478
pizza|pizza quatre fromages|Pizza 4 fromages|269|11.2|30.5|10.7|25478
pizza|pizza 3 fromages|Pizza 3 fromages|269|11.2|30.5|10.7|25478
quiche|tarte aux legumes|Tarte aux légumes|216|5|21.8|11.7|25417
quiche|tarte a l oignon|Tarte à l'oignon|280|7|23.5|17.2|25529
quiche|tarte aux poireaux|Tarte aux poireaux|229|5.3|20.9|13.3|25553
quiche|tarte flambee|Tarte flambée|300|8.8|31.8|14.8|25550
quiche|flammekueche|Flammekueche|300|8.8|31.8|14.8|25550
quiche|friand|Friand|311|8.4|27.5|18.2|25578
quiche|feuillete|Feuilleté|311|8.4|27.5|18.2|25578
lasagnes|gratin de pates|Gratin de pâtes|179|7.1|16.4|9.2|25122
gratin|gratin de legumes|Gratin de légumes|107|3.1|3.6|8.5|25238
gratin|moussaka|Moussaka|147|5.8|5.2|10.8|25123
gratin|endives au jambon|Endives au jambon|109|7.4|4.7|6.3|25073
legumes-farcis|legumes farcis|Légumes farcis|92|4.7|3.6|6.2|25511
boulettes|paupiette|Paupiette|276|22|0.5|20.5|25213
burger|cheeseburger|Cheeseburger|290|14|22.3|15.8|25414
nem|samoussa|Samoussa|187|12.2|8.5|11.5|25438
nem|samosa|Samoussa|187|12.2|8.5|11.5|25438
nem|accra|Accra|275|12.4|15.1|17.6|25433
nem|beignet de crevette|Beignet de crevette|260|6.5|35.5|10|10023
sandwich|jambon beurre|Sandwich jambon-beurre|285|11.6|35.1|10.5|25517|200
sandwich|panini|Panini|237|14.2|25.7|8.3|25434
sandwich|bagel|Bagel garni|212|9.2|27|7.5|m48
sandwich|quesadilla|Quesadilla|230|10.7|25|10.7|m10
sandwich|wrap|Wrap|234|8.6|25.2|10.4|25648
sandwich|croque monsieur|Croque-monsieur|253|10.6|26.1|11.4|25547
sandwich|croque madame|Croque-madame|261|13.7|16.1|15.5|25542
sandwich|hot dog|Hot-dog|278|10.9|26.3|13.8|25403
sandwich|fajita|Fajita|158|12.7|16|4.5|25460
sandwich|burrito|Burrito|170|8|14.3|8.5|25459
riz-cantonais|pad thai|Pad thaï|167|5.7|21.3|4.8|m145
riz-cantonais|wok|Wok|110|6|10.5|3.3|m57
poke|bibimbap|Bibimbap|142|4.7|21|3.9|m41
couscous|couscous royal|Couscous royal|132|7.7|14|4.5|25127
couscous|couscous poulet|Couscous au poulet|130|7.5|15.6|3.9|25138
couscous|tajine|Tajine|127|7.5|14.4|3.7|25204
couscous|paella|Paëlla|148|7.9|17.1|4.9|25031
plat-cuisine|blanquette|Blanquette de veau|113|15.4|3.1|4|25001
plat-cuisine|boeuf bourguignon|Bœuf bourguignon|84|10.3|4.2|2.6|25033
plat-cuisine|curry|Curry de poulet|125|10.6|4.1|6.9|25174
plat-cuisine|pot au feu|Pot-au-feu|78|10.9|3.2|2|25013
plat-cuisine|risotto|Risotto|120|2.9|18.4|3.8|25187
plat-cuisine|cassoulet|Cassoulet|129|8.1|9.4|5.8|25002
plat-cuisine|choucroute|Choucroute garnie|109|5.1|2.8|8.1|25003
sauce-creme|sauce curry|Sauce curry|77|1|10.6|3.2|11132
sauce-creme|sauce champignon|Sauce aux champignons|99|3.2|6.3|6.3|11160
sauce-creme|sauce poivre|Sauce au poivre|160|1|4.8|14.8|11182
sauce-creme|sauce au poivre|Sauce au poivre|160|1|4.8|14.8|11182
sauce-creme|sauce roquefort|Sauce au roquefort|128|2.9|4.4|10.9|11191
sauce-creme|sauce bechamel|Béchamel|105|2.6|6.2|7.4|11101
sauce-creme|bechamel|Béchamel|105|2.6|6.2|7.4|11101
chocolat-noir|chocolat|Chocolat|552|7.6|50.4|34.2|31120
chocolat-lait|chocolat blanc|Chocolat blanc|563|6.2|57.1|34.2|31010
chocolat-lait|barre chocolatee|Barre chocolatée|492|5.6|61.4|24.1|31000
chocolat-lait|snickers|*Snickers|481|8.6|60|23|m80
chocolat-lait|mars|*Mars|448|4|70|16.6|m59
chocolat-lait|twix|*Twix|493|4.4|65|24|m78
chocolat-lait|bounty|*Bounty|487|3.7|59|25.7|m50
chocolat-lait|kinder bueno|*Kinder Bueno|572|8.6|49.5|37.3|m56
chocolat-lait|kinder|*Kinder|566|8.7|53.5|35|m60
chocolat-lait|kit kat|*Kit Kat|514|6.8|59.2|26.9|m46
chocolat-lait|kitkat|*Kit Kat|514|6.8|59.2|26.9|m46
pate-tartiner|nutella|*Nutella|539|6.3|57.5|30.9|m213
gateau|cake|Cake|360|4.2|55.2|12.6|23909
gateau|patisserie|Pâtisserie|279|4.2|35.5|12.9|23900
gateau|tiramisu|Tiramisu|242|4.2|30.2|9.8|19698
gateau|cheesecake|Cheesecake|337|5.4|34.1|19.7|23001
gateau|quatre quarts|Quatre-quarts|440|5.9|46|25.6|23080
gateau|galette des rois|Galette des rois|438|7.6|33.4|30|23684
gateau|buche de noel|Bûche de Noël|363|4.2|39.8|20.4|23030
gateau|buche|Bûche|363|4.2|39.8|20.4|23030
gateau|pain d epices|Pain d'épices|318|3.1|71.8|1.1|23200
gateau|macaron|Macaron|448|11|56.5|19|23024
gateau|chouquette|Chouquette|408|9.1|40.6|22.9|23467
gateau|fondant|Fondant au chocolat|467|6|43|29.7|23586
tarte|tarte tatin|Tarte tatin|245|1.8|38.1|9.2|23496
tarte|tarte aux pommes|Tarte aux pommes|227|2.5|32.7|8.8|23490
tarte|crumble|Crumble aux pommes|226|1.7|35.4|8.2|23493
tarte|clafoutis|Clafoutis|198|5.1|29.4|6.4|39216
eclair|chou a la creme|Chou à la crème|325|4.5|25.1|22.9|23455
eclair|profiterole|Profiteroles|251|5.1|31.1|11.4|23474
eclair|mille feuille|Mille-feuille|292|3.9|43.7|11.3|24666
eclair|flan|Flan pâtissier|211|3.9|33.2|6.8|23525
eclair|paris brest|Paris-brest|327|5.4|29.1|20.5|23005
mousse|creme brulee|Crème brûlée|269|4.3|17.5|20.1|39213
mousse|panna cotta|Panna cotta|192|2.6|15.9|12.1|19685
riz-au-lait|semoule au lait|Semoule au lait|132|3.3|18.9|4.7|39218
riz-au-lait|gateau de riz|Gâteau de riz|144|3.3|25.4|3.2|23536
riz-au-lait|gateau de semoule|Gâteau de semoule|146|3.8|24.5|3.6|23534
riz-au-lait|ile flottante|Île flottante|131|4.6|21.4|3|39215
brownie|muffin|Muffin|397|4.8|49.1|19.9|23951
brownie|beignet|Beignet|391|5.1|49.5|19|23881
brownie|donut|Donut|404|7.2|39.4|23.7|23880
brownie|madeleine|Madeleine|453|5.9|52.4|24.1|24630
brownie|financier|Financier|447|8.3|44.3|25.7|24664
cookie|biscuit|Biscuit sec|433|7.8|67.8|13.8|24000
cookie|speculoos|Spéculoos|476|5.6|71.2|18.1|24009
cookie|biscuits aperitif|Biscuits apéritif|480|10.2|61.2|20.9|38399
cookie|sable|Sablé|484|8.4|59.4|22.9|24071
cookie|petit beurre|Petit beurre|450|7.8|73.4|13.3|24015
cookie|palmier|Palmier|499|5.9|47.8|30.4|24660
cookie|prince|*Prince chocolat|466|6.3|69|17|m31
cookie|bn|*BN chocolat|463|6.5|69.7|17|m25
cookie|gateau sec|Biscuit sec|433|7.8|67.8|13.8|24000
barre-cereales|barre energetique|Barre énergétique|390|9.9|48.8|15.6|m76
glace|glace|Glace|171|2.8|25|6.5|39527
glace|creme glacee|Crème glacée|171|2.8|25|6.5|39527
glace|sorbet|Sorbet|122|0.4|28.7|0.6|39524
glace|magnum|*Magnum|306|3.9|30.2|18|m34
glace|yaourt glace|Yaourt glacé|169|3.5|25|6.4|m107
bonbons|haribo|Bonbons gélifiés|346|4.5|80|0.5|m1313
miel|sirop d erable|Sirop d'érable|269|0|67.2|0.1|31034
miel|sirop d agave|Sirop d'agave|310|0.1|76|0.5|m339
confiture|gelee|Gelée de fruits|252|0.1|61.9|0.1|30886
confiture|creme de marrons|Crème de marrons|278|1.1|65.9|0.7|15013
vinaigrette|sauce salade|Sauce salade|303|0.6|6.2|30.5|11187
mayonnaise|sauce burger|Sauce burger|427|1.3|13.2|40.4|11196
mayonnaise|sauce algerienne|Sauce algérienne|486|1.8|14|46.8|11240
mayonnaise|sauce samourai|Sauce samouraï|523|1.1|5.1|55.2|11246
mayonnaise|aioli|Aïoli|480|1.1|5.4|50.2|11168
mayonnaise|sauce blanche|Sauce blanche|543|1.2|2.9|59.6|m35
ketchup|moutarde|Moutarde|151|6.9|4.3|11.2|11013
ketchup|sauce barbecue|Sauce barbecue|136|0.6|30.3|0.6|11100
ketchup|sauce soja|Sauce soja|40|7.2|1.7|0.2|11104
cafe-lait|latte|Latte|39|2.8|4.2|1.2|r19033*200+18004*50
cafe-lait|flat white|Flat white|36|2.5|4|1.1|r19033*130+18004*50
jus|jus d orange|Jus d'orange|45|0.7|9.2|0.2|2013
jus|jus de pomme|Jus de pomme|49|0.2|11.4|0.1|2074
jus|jus de raisin|Jus de raisin|69|0.2|16.3|0.1|2016
jus|nectar|Nectar|50|0.2|12.1|0.1|2371
soda|limonade|Limonade|33|0|8.2|0|18010
soda|sirop|Sirop à l'eau|31|0.1|7.7|0|18058
soda|diabolo|Diabolo|34|0.1|8.4|0|18039
soda|citronnade|Citronnade|23|0|5.8|0|18299
soda|ice tea|Thé glacé|23|0|5.8|0|18075
soda|the glace|Thé glacé|23|0|5.8|0|18075
biere|panache|Panaché|39|0|6.3|0|5004
vin|vin rouge|Vin rouge|76|0.2|0|0.2|5214
vin|vin blanc|Vin blanc|55|0.2|0.2|0|5215
vin|champagne|Champagne|76|0.3|1.4|0|5207
vin|cidre|Cidre|36|0.1|3.7|0.1|5003
vin|kir|Kir|75|0.2|3.3|0|1018
vin|prosecco|Prosecco|72|0.1|1.8|0|5201
cocktail|sangria|Sangria|89|0|11|0.1|1017
cocktail|punch|Punch|159|0.6|17.8|0.3|1022
alcool-fort|rhum|Rhum|234|0|0|0|1004
alcool-fort|gin|Gin|265|0|0|0|1002
alcool-fort|pastis|Pastis|274|0|2.9|0|1000
alcool-fort|cognac|Cognac|222|0|0.8|0|1023
alcool-fort|vodka|Vodka|250|0|0|0|1008
riz-cru|riz complet cru|Riz complet (cru)|350|7.4|71.4|2.8|9102|60
pates-crues|pates completes crues|Pâtes complètes (crues)|353|12.6|67.6|2.2|9870|60
quinoa|quinoa cru|Quinoa (cru)|358|14.1|58.1|6.1|9340|60
quinoa|quinoa sec|Quinoa (cru)|358|14.1|58.1|6.1|9340|60
semoule|semoule crue|Semoule (crue)|366|13.5|72.7|1.3|9681|60
semoule|semoule seche|Semoule (crue)|366|13.5|72.7|1.3|9681|60
boulgour|boulgour cru|Boulgour (cru)|347|12.6|65.8|1.4|9690|60
boulgour|boulgour sec|Boulgour (cru)|347|12.6|65.8|1.4|9690|60
lentilles|lentilles crues|Lentilles (crues)|327|25.1|44.5|1.8|20359|60
lentilles|lentilles seches|Lentilles (crues)|327|25.1|44.5|1.8|20359|60
pois-chiches|pois chiches secs|Pois chiches (secs)|350|20.5|47.5|6|20516|60
haricots-rouges|haricots rouges secs|Haricots rouges (secs)|314|22.5|46.1|1.1|20525|60
avoine|farine|Farine de blé|350|9.9|73.7|1|9436
avoine|farine d avoine|Farine d'avoine|369|11.4|57.7|7.8|32140
riz-cru|creme de riz|Crème de riz|357|8|73.9|2.5|9520
riz-cru|farine de riz|Farine de riz|357|8|73.9|2.5|9520
cookie|oreo|*Oreo|479|5|68|20|m193
vin|vin rose|Vin rosé|69|0.1|1.4|0|5216
biere|biere sans alcool|Bière sans alcool|29|0.2|6.1|0.1|5030
biere|biere blanche|Bière blanche|61|0.5|7.5|0.2|5009
pain|tortilla de ble|Tortilla de blé|320|8.8|53|7.5|7815
pain|galette de ble|Galette de blé|320|8.8|53|7.5|7815
legumes|macedoine|Macédoine de légumes|40|2.3|5.6|0.3|20051
fromage-pate-molle|morbier|Morbier|355|22.4|0|29.2|12743
fromage|gouda|Gouda|369|24.2|0|30.2|12736
fromage|edam|Edam|320|25.2|0|24.4|12729
fromage|cantal|Cantal|378|24.8|0|31|12724
fromage|mimolette|Mimolette|319|25.3|0|24.2|12740
fromage|raclette fromage|Fromage à raclette|342|22.9|0|27.5|12749
fromage|fromage a raclette|Fromage à raclette|342|22.9|0|27.5|12749
eclair|creme caramel|Crème caramel|155|4.7|21|5.7|39209
gateau|gateau au chocolat|Gâteau au chocolat|445|5.9|51|24|23585
gateau|fondant au chocolat|Fondant au chocolat|467|6|43|29.7|23586
tarte|tarte au citron|Tarte au citron|319|5.6|43.1|13.6|23485
tarte|tarte aux fraises|Tarte aux fraises|318|3.2|31|19.8|23491
tarte|tarte aux abricots|Tarte aux abricots|285|3.2|41|10.7|23494
jus|jus multifruit|Jus multifruit|46|0.2|11.2|0.1|2035
jus|jus d ananas|Jus d'ananas|53|0.4|12.1|0.1|2073
jus|jus de tomate|Jus de tomate|23|0.9|4.1|0.2|2026
plat-cuisine|poulet basquaise|Poulet basquaise|107|9.3|2.5|6.4|25190
plat-cuisine|poulet au curry|Poulet au curry|125|10.6|4.1|6.9|25174
plat-cuisine|poulet coco|Poulet au curry et au lait de coco|125|10.6|4.1|6.9|25174
plat-cuisine|boeuf aux carottes|Bœuf aux carottes|95|13.2|2.9|3.1|25065
soupe|soupe de poisson|Soupe de poisson|50|4.1|2.7|2.4|25904
salade-composee|carottes rapees|Carottes râpées|74|0.8|5.7|4.8|26257|120
salade-composee|coleslaw|Coleslaw|105|0.9|5.8|8.1|26259|120
sandwich|sandwich thon crudites|Sandwich thon crudités|275|10.3|32.1|11.3|25431
sandwich|sandwich poulet crudites|Sandwich poulet crudités|263|10.4|34.9|8.5|25476
sandwich|sandwich thon|Sandwich thon crudités|275|10.3|32.1|11.3|25431
sandwich|sandwich poulet|Sandwich poulet crudités|263|10.4|34.9|8.5|25476
sandwich|sandwich jambon beurre|Sandwich jambon-beurre|285|11.6|35.1|10.5|25517|200
sandwich|sandwich jambon fromage|Sandwich jambon fromage|298|13.4|30.2|13.2|25521
skyr|skyr vanille|Skyr aromatisé|76|8.6|9.6|0.5|m290
skyr|skyr aux fruits|Skyr aux fruits|76|8.6|9.6|0.5|m290
houmous|tzatziki|Tzatziki|138|5|3.6|10.7|m270
legumes|petits pois carottes|Petits pois et carottes|54|2.5|8.6|0.4|20093
legumes|petits pois et carottes|Petits pois et carottes|54|2.5|8.6|0.4|20093
omelette|omelette aux champignons|Omelette aux champignons|125|8.1|2.3|9.2|22508|180
omelette|omelette champignons|Omelette aux champignons|125|8.1|2.3|9.2|22508|180
omelette|omelette au fromage|Omelette au fromage|255|17.7|2.6|19.3|22506|180
omelette|omelette fromage|Omelette au fromage|255|17.7|2.6|19.3|22506|180
omelette|omelette aux lardons|Omelette aux lardons|267|12.5|1.5|23.5|22507|180
omelette|omelette au jambon|Omelette garnie|179|9.6|4.8|13.2|22511|180
omelette|omelette jambon fromage|Omelette garnie|179|9.6|4.8|13.2|22511|180`.split("\n").map(l => l.split("|"));
