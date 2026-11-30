/** Curated real wildlife photographs and footage. Each asset retains its own license.
 * Only the server constructs URLs from these fixed filenames; users cannot supply URLs.
 */
export type MediaAsset={file:string;author:string;license:'CC0-1.0'|'CC-BY-2.0'|'CC-BY-4.0'|'CC-BY-SA-2.0'|'CC-BY-SA-3.0'|'CC-BY-SA-4.0';rendition:'original'|'960px'|'500px'|'360p'|'480p'};
type AnimalMedia={photo:MediaAsset;video?:MediaAsset};
const photo=(file:string,author:string,license:MediaAsset['license'],rendition:MediaAsset['rendition']='960px'):MediaAsset=>({file,author,license,rendition});
const video=(file:string,author:string,license:MediaAsset['license'],rendition:MediaAsset['rendition']='360p'):MediaAsset=>({file,author,license,rendition});
export const animalMedia:Readonly<Record<string,AnimalMedia>>=Object.freeze({
 vulture:{photo:photo('Bearded Vulture flying.jpg','Lion Key','CC-BY-SA-4.0'),video:video('Griffon Vulture. Gyps fulvus video.webm','Gailhampshire (gails_pictures)','CC-BY-2.0','original')},
 tiger:{photo:photo('Walking tiger female.jpg','Charles J. Sharp','CC-BY-SA-4.0'),video:video('Siberian tiger (Panthera tigris altaica) pacing around.webm','Uusijani','CC0-1.0')},
 frog:{photo:photo('Tomato Frog dyscophus guineti.jpg','Paul Harrison','CC-BY-SA-4.0'),video:video('Frog in the swamp.webm','Yosef Ben Melamed','CC-BY-SA-4.0','480p')},
 turtle:{photo:photo('Eastern box turtle walking through grass.jpg','Aaron Lucas','CC-BY-SA-4.0'),video:video('Tortoises walk.webm','Kasyap','CC0-1.0')},
 british_cat:{photo:photo('British Shorthair golden shaded cat.jpg','Nurci034','CC0-1.0','original'),video:video('Katze isst Katzengras 20250531 C1387.webm','PantheraLeo1359531','CC-BY-4.0')},
 doberman:{photo:photo('Doberman Pinscher red standing.jpg','John Adams','CC-BY-SA-2.0')},
 owl:{photo:photo('Eurasian Eagle-Owl RWD.jpg','DickDaniels','CC-BY-SA-3.0'),video:video('Great grey owl (Strix nebulosa).webm','The Nature Box','CC-BY-SA-3.0')},
 fox:{photo:photo('Rotfuchs vor einem Baum.jpg','Rettinghaus jr.','CC-BY-4.0'),video:video('Red fox hunting.webm','Scarabinol','CC-BY-SA-4.0')}
});
export function sourcePage(asset:MediaAsset){return 'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(asset.file.replaceAll(' ','_'));}
export function licensePage(asset:MediaAsset){const id=asset.license;if(id==='CC0-1.0')return 'https://creativecommons.org/publicdomain/zero/1.0/';return 'https://creativecommons.org/licenses/'+id.slice(3,-4).toLowerCase()+'/'+id.slice(-3)+'/';}
export function getAnimalMedia(id:string){return Object.hasOwn(animalMedia,id)?animalMedia[id]:undefined;}
