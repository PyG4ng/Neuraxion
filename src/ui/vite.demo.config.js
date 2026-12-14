// Démonstration hors ligne : npm run build:demo produit dist/demo/neuraxion-demo.html, un seul
// fichier qui s'ouvre d'un double-clic, sans serveur, sans API et sans réseau. C'est le mode simulé
// (vite --mode mock) : toutes les réponses sont fictives, et l'interface le dit sur chaque écran.
//
// Un navigateur refuse de charger un module ou une police depuis un fichier local voisin : le
// script et les styles sont donc recopiés dans la page, et les polices dans les styles.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const OUTPUT = "neuraxion-demo.html";

function singleFile() {
  return {
    name: "neuraxion-single-file",
    enforce: "post",
    // Après toutes les autres extensions : Vite finit d'écrire le code des modules (ses repères
    // de préchargement) dans ce même crochet, et la page doit recevoir le code terminé.
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const page = Object.values(bundle).find((file) =>
          file.fileName.endsWith(".html"),
        );
        for (const file of Object.values(bundle)) {
          if (file === page) continue;
          const reference = file.fileName.replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&",
          );
          if (file.type === "chunk") {
            const tag = new RegExp(
              `<script[^>]*src="[^"]*${reference}"[^>]*></script>`,
            );
            if (!tag.test(page.source))
              throw new Error(`Script non relié à la page : ${file.fileName}`);
            // La fonction de remplacement évite que les $ du code soient lus comme des motifs.
            page.source = page.source.replace(
              tag,
              () =>
                `<script type="module">${file.code.replaceAll("</script", "<\\/script")}</script>`,
            );
          } else if (file.fileName.endsWith(".css")) {
            const tag = new RegExp(`<link[^>]*href="[^"]*${reference}"[^>]*>`);
            if (!tag.test(page.source))
              throw new Error(
                `Feuille de style non reliée à la page : ${file.fileName}`,
              );
            page.source = page.source.replace(
              tag,
              () => `<style>${file.source}</style>`,
            );
          } else {
            throw new Error(`Fichier resté hors de la page : ${file.fileName}`);
          }
          delete bundle[file.fileName];
        }
        page.fileName = OUTPUT;
      },
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), singleFile()],
  build: {
    outDir: "dist/demo",
    // Tout fichier importé (les polices) est écrit dans les styles, quelle que soit sa taille.
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
