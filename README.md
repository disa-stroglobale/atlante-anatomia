# Atlante di anatomia

Atlante 3D del corpo umano in italiano: ossa, muscoli, articolazioni, vasi, nervi e organi, con il dettaglio di ogni struttura.

È un sito statico: basta pubblicare questa cartella, per esempio con GitHub Pages (Settings → Pages → Deploy from a branch → `main`, `/ (root)`). Per provarlo sul proprio computer serve un piccolo server locale, per esempio `python3 -m http.server`.

Serve per studiare. Non è uno strumento clinico e i testi non sono stati rivisti da medici.

## Fonti e licenze

I modelli e i dati adattati (`models/`, `data/`) hanno licenza [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.it) e derivano da:

- Z-Anatomy, the libre 3D atlas of anatomy, di Gauthier Kervyn e Marcin Zielinski (CC BY-SA 4.0)
- BodyParts3D, © The Database Center for Life Science (CC BY 4.0)
- Svitylo 3D Anatomy Atlas 1.2.0, adattamento per il web (CC BY-SA 4.0)
- Brain for Blender, di Anderson M. Winkler (CC BY-SA 3.0)
- Nervi cranici: University of Dundee, CAHID (CC BY 4.0)
- Reni e ureteri: Human Reference Atlas (CC BY 4.0)
- Orecchio interno: OpenEar (CC BY 4.0)

Modifiche: nomi tradotti in italiano, file alleggeriti, superfici arrotondate nella vista di dettaglio, organi mostrati anche in trasparenza e in sezione, parti delle ossa posizionate e descritte, muscoli e legamenti collegati alle ossa vicine.

three.js e meshoptimizer: licenza MIT. Alegreya e Alegreya Sans: SIL Open Font License. I testi delle licenze sono in `vendor/` e `font/`.
