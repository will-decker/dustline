# DUSTLINE · Sources

The route, vehicles, pilot, relay, signs, surface detail, effects, identity and synthesized audio were created for DUSTLINE. The vehicles share a suspension design. No film footage, likenesses, character models, dialogue, music or sampled effects are used.

## Lunar relief

**NASA/GSFC/Intuitive Machines** · Lunar Reconnaissance Orbiter Camera (LROC), with the Arizona State University LROC team. The source is the [Apollo 15 narrow-angle camera digital terrain model](https://data.lroc.im-ldi.com/lroc/view_rdr_product/NAC_DTM_APOLLO15), product `NAC_DTM_APOLLO15`, 2 m per pixel, from NASA's Planetary Data System. See the [LROC terms and citation guidance](https://www.lroc.im-ldi.com/about/terms) and the [PDS data file](https://pds.lroc.im-ldi.com/data/LRO-L-LROC-5-RDR-V1.0/LROLRC_2001/DATA/SDP/NAC_DTM/APOLLO15/NAC_DTM_APOLLO15.TIF).

The terrain generator crops, bends, blends and rescales parts of the elevation field for the distant mountains. The driving surface, impact bowls, contours near the route and small-scale soil are original. The course is fictional.

SHA-256 of the original GeoTIFF is `adfc695c4cc5ccfc40db3fbed585f66259e60ab545c4d1451b20ebabb9725104`.

## Earth

**NASA / Apollo 17 crew**, frame AS17-148-22727, December 7, 1972. [The Blue Marble from Apollo 17](https://science.nasa.gov/svs/the-blue-marble-from-apollo-17-101/) · [NASA Scientific Visualization Studio JPEG](https://svs.gsfc.nasa.gov/vis/a030000/a030600/a030613/blue_marble_apollo_17_19721207_print.jpg). The sky shader adjusts phase, orientation, color, scale and position for this composition.

SHA-256 of the JPEG is `13419b34c17722be52b4a71a7f0beb3ecc8673183c8a2cee8572d5cd9bbe3f93`.

## Photographic references

The highlights on the rover and nearly black shadows were judged against the [Apollo 15 rover photograph, AS15-86-11603](https://www.nasa.gov/image-article/apollo-15-lunar-roving-vehicle/). The contrast between foreground debris, fractured boulders and broad pale hills was judged against [Apollo 17 EVA, AS17-146-22294](https://science.nasa.gov/resource/apollo-17-eva/). These two photographs are references only. The original rover, pressure suit, interceptor, receiver gates and broken deep-space antenna were modelled in Blender.

## Runtime and type

- [Three.js](three.txt) and [meshoptimizer](meshoptimizer.txt) · MIT
- [Rapier 3D](rapier.txt) · Apache 2.0
- [ws](ws.txt) · MIT, for the optional private-room server
- [Barlow](barlow.txt), [Barlow Condensed](barlow-condensed.txt) and [IBM Plex Mono](ibm-plex-mono.txt) via Fontsource · SIL Open Font License 1.1

The game serves its graphics, physics, models, maps and typography locally.
