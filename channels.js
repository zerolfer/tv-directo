// Catálogo de canales.
//
// - CORE_CHANNELS: canales principales definidos a mano (logos oficiales en assets/logos).
// - El resto se carga desde la lista pública de TDTChannels
//   (https://github.com/LaQuay/TDTChannels), que solo recoge emisiones oficiales.
// - OVERRIDES: correcciones a canales de TDTChannels (logo, fuente, ajustes).
//
// Cada canal tiene una lista de fuentes (`sources`) que se prueban en orden:
//   { kind: "hls",   url }  -> emisión .m3u8 en abierto, reproducida con hls.js
//   { kind: "embed", url }  -> reproductor web (atresplayer, Twitch, YouTube…)
//   { kind: "web",   url }  -> la web oficial del canal, cuando es el único sitio
//                              donde emite (p. ej. TPA). Mejor en la app de escritorio.

// Antena 3 y La Sexta: primero la emisión directa que da la API pública de
// atresplayer (`atres` = id del directo; el enlace se pide al reproducir y se
// renueva solo al caducar). Si falla, el reproductor web de atresplayer.
const ATRES_NOTE = "Emisión directa de Atresmedia, sin los anuncios del reproductor de atresplayer.";

// App: reproductor oficial integrado. Web: enlace externo, sin transportar vídeo.
const MEDIASET_NOTE = "Apps: reproductor integrado de Mediaset Infinity. Web: abre el directo en otra pestaña.";
function mediasetSources(id, slug = id) {
  // Estos directos propios reproducen sin cuenta tras responder a sus cookies.
  // Los demás accesos antiguos redirigen actualmente a Mediaset Infinity.
  const external = {
    telecinco: { externalUrl: "https://www.telecinco.es/endirecto/", externalLabel: "Telecinco.es" },
    cuatro: { externalUrl: "https://www.cuatro.com/en-directo/", externalLabel: "Cuatro.com" },
  };
  return [
    { kind: "web", label: "Mediaset Infinity", url: `https://www.mediasetinfinity.es/directo/${slug}/`, externalOnWeb: true, ...external[id] },
  ];
}

window.CORE_CHANNELS = [
  {
    id: "la1",
    name: "La 1",
    logo: "assets/logos/la1.svg",
    sources: [{ kind: "hls", label: "RTVE", url: "https://rtvelivestream.rtve.es/rtvesec/la1/la1_main_dvr.m3u8" }],
    web: "https://www.rtve.es/play/videos/directo/la-1/",
  },
  {
    id: "antena3",
    name: "Antena 3",
    logo: "assets/logos/antena3.svg",
    sources: [
      { kind: "hls", label: "Directo", atres: "5a6a165a7ed1a834493ebf6a" },
      { kind: "embed", label: "atresplayer", url: "https://www.atresplayer.com/directos/antena3/", desktopOnly: true },
    ],
    web: "https://www.atresplayer.com/directos/antena3/",
    note: ATRES_NOTE,
  },
  {
    id: "lasexta",
    name: "La Sexta",
    logo: "assets/logos/lasexta.svg",
    sources: [
      { kind: "hls", label: "Directo", atres: "5a6a172c7ed1a834493ebf6b" },
      { kind: "embed", label: "atresplayer", url: "https://www.atresplayer.com/directos/lasexta/", desktopOnly: true },
    ],
    web: "https://www.atresplayer.com/directos/lasexta/",
    note: ATRES_NOTE,
  },
  {
    id: "telecinco",
    name: "Telecinco",
    logo: "https://graph.facebook.com/tele5/picture?width=200&height=200",
    sources: mediasetSources("telecinco"),
    web: "https://www.telecinco.es/endirecto/",
    epg: "Telecinco.TV",
    focus: "auto",
    note: MEDIASET_NOTE,
  },
  {
    id: "cuatro",
    name: "Cuatro",
    logo: "https://graph.facebook.com/cuatro/picture?width=200&height=200",
    sources: mediasetSources("cuatro"),
    web: "https://www.cuatro.com/en-directo/",
    epg: "Cuatro.TV",
    focus: "auto",
    note: MEDIASET_NOTE,
  },
  ...[
    ["fdf", "FDF", "FDF.TV", "factoriadeficcion"],
    ["divinity", "Divinity", "Divinity.TV", "divinityes"],
    ["energy", "Energy", "Energy.TV", "E.EnergyTV"],
    ["bemad", "Be Mad", "Bemad.TV", "BeMadTV"],
    ["boing", "Boing", "Boing.TV", "boinges"],
  ].map(([id, name, epg, fb, slug = id]) => ({
    id, name, epg,
    logo: `https://graph.facebook.com/${fb}/picture?width=200&height=200`,
    sources: mediasetSources(id, slug),
    web: `https://www.mediasetinfinity.es/directo/${slug}/`,
    focus: "auto",
    note: MEDIASET_NOTE,
  })),
  {
    id: "la2",
    name: "La 2",
    logo: "assets/logos/la2.svg",
    sources: [{ kind: "hls", label: "RTVE", url: "https://rtvelivestream.rtve.es/rtvesec/la2/la2_main_dvr.m3u8" }],
    web: "https://www.rtve.es/play/videos/directo/la-2/",
  },
  {
    id: "24h",
    name: "24h",
    logo: "assets/logos/24h.png",
    sources: [
      { kind: "hls", label: "RTVE", url: "https://rtvelivestream.rtve.es/rtvesec/24h/24h_main_dvr.m3u8" },
      { kind: "hls", label: "RTVE 2", url: "https://ztnr.rtve.es/ztnr/1694255.m3u8" },
    ],
    web: "https://www.rtve.es/play/videos/directo/canales-lineales/24h/",
  },
];

// Correcciones por id (el id es el nombre del canal "slugificado")
window.OVERRIDES = {
  tpa7: {
    name: "TPA7",
    logo: "assets/logos/tpa7.svg",
    sources: [{ kind: "web", label: "rtpa.es", url: "https://www.rtpa.es/tpa-television", externalOnWeb: true }],
    // La app busca el reproductor dentro de la web y lo amplía a toda la pantalla
    focus: "auto",
    note: "Desde la web de RTPA (solo emite allí).",
  },
};

// Grupos de la lista "Todos", en orden. `ambits` son los nombres de TDTChannels.
window.GROUPS = [
  { id: "principales", label: "Principales" },
  { id: "nacionales", label: "Nacionales", ambits: ["Generalistas"] },
  { id: "noticias", label: "Noticias", ambits: ["Informativos"] },
  { id: "deportes", label: "Deportes", ambits: ["Deportivos"] },
  { id: "infantiles", label: "Infantiles", ambits: ["Infantiles"] },
  { id: "streamers", label: "Streamers", ambits: ["Streaming"] },
  { id: "eventos", label: "Eventos y canales temporales", ambits: ["Eventuales"] },
  // Todo lo demás de España son comunidades autónomas -> grupo "autonomicos"
];

window.REGIONS_DISPLAY = {
  "P. de Asturias": "Asturias",
  "C. de Madrid": "Madrid",
  "C. Foral de Navarra": "Navarra",
  "C. Valenciana": "Comunitat Valenciana",
  "R. de Murcia": "Murcia",
  "Illes Balears": "Islas Baleares",
};

window.DEFAULT_FAVORITES = ["la1", "antena3", "lasexta"];
window.DEFAULT_REGION = "P. de Asturias";

window.TDT_LIST_URL = "https://www.tdtchannels.com/lists/tv.json";

// Atresplayer bloquea su API a otras webs (CORS); en la web publicada la app la
// pide desde un iframe aislado (ver atresUrl en app.js). ATRES_PROXY es un
// último recurso opcional: URL de un proxy propio (+ id del directo).
window.ATRES_PROXY = null;
// TDTChannels a veces no da permiso a otros dominios: reenvío de vercel.json.
window.TDT_LIST_PROXY = "/tdt/tv.json";
// La app de escritorio no tiene ese reenvío: usa el de la web publicada.
window.TDT_LIST_PROXY_WEB = "https://tv-directo.vercel.app/tdt/tv.json";

// Versión que se enseña al entrar o salir de la sesión de edición. Se sube a la vez
// que la de package.json (lo comprueba tests/version.test.js).
window.APP_VERSION = "0.8.8";

// Canales añadidos y editados, comunes a todas las copias (api/channels.js).
// La web publicada usa su propia /api/channels; la app de escritorio, esta.
window.CHANNELS_API = "https://tv-directo.vercel.app/api/channels";
// Web publicada: la app de Android le pide sus funciones (/api/epg, /api/live…)
window.WEB_ORIGIN = "https://tv-directo.vercel.app";

// Identificación de la app ante YouTube (sin ella, sus vídeos incrustados dan "Error 153")
window.YT_REFERRER = "https://es.local.tvdirecto/";

// Descarga de la app de escritorio (franja de la versión web). Ojo: el
// repositorio es privado, así que este enlace solo funciona con sesión en GitHub.
window.DESKTOP_APP_URL = "https://github.com/zerolfer/tv-directo/releases/latest";
// Nombre fijo en cada versión publicada (ver mobile/build.sh)
window.ANDROID_APP_URL = "https://github.com/zerolfer/tv-directo/releases/latest/download/TV-en-Directo.apk";
