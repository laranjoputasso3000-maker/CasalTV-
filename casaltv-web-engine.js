/*
 * CasalTV Web Engine — reconstruído a partir do teste funcional enviado.
 * O Index fornece apenas os elementos da interface. Este arquivo controla
 * catálogo, busca, detalhes, player, lista local e sincronização Supabase.
 * Caminho esperado: ./main/casaltv-web-engine.js
 */
(() => {
  'use strict';
  const CASALTV_SUPABASE = Object.freeze({
    url: 'https://vwgeazpvioiefrwwtdug.supabase.co',
    publishableKey: 'sb_publishable_XGMYlKih63Ctyx9RGJ-79g_1he0NdNP'
  });
  const CASALTV_ENGINE_VERSION = '2.0.0';
  const TMDB_TIMEOUT_MS = 12000;


const CASAL='helio-maria';
const $=s=>document.querySelector(s), IMG='https://image.tmdb.org/t/p/';
const savedProfile=(()=>{try{return localStorage.getItem('casaltv.profile')}catch{return null}})();
if(savedProfile&&$('#eu')&&Array.from($('#eu').options).some(o=>o.value===savedProfile))$('#eu').value=savedProfile;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const cache=new Map(), itens=new Map();
// O token real da TMDB fica no segredo TMDB_READ_TOKEN do Cloudflare Pages.
const TOKEN='cloudflare-proxy'; // Apenas marcador interno de cache; credencial real fica no Cloudflare.
async function tmdb(path,params={}){
 const u=path+'?'+new URLSearchParams({language:'pt-BR',...params});
 if(!cache.has(u)){
  const request=(async()=>{
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),TMDB_TIMEOUT_MS);
   try{
    const response=await fetch('/tmdb?path='+encodeURIComponent(path)+'&'+new URLSearchParams({language:'pt-BR',...params}).toString(),{
     headers:{accept:'application/json'},signal:controller.signal
    });
    if(!response.ok){let detail='';try{const payload=await response.json();detail=payload.status_message||payload.error||''}catch{}throw Error('TMDB '+response.status+(detail?': '+detail:''));}
    return await response.json();
   }catch(error){
    if(error?.name==='AbortError')throw Error('TMDB demorou mais de '+(TMDB_TIMEOUT_MS/1000)+' segundos para responder.');
    throw error;
   }finally{clearTimeout(timer)}
  })();
  cache.set(u,request.catch(error=>{cache.delete(u);throw error}));
 }
 return cache.get(u);
}
const norm=(x,t)=>({id:x.id,tipo:t||x.media_type,titulo:x.title||x.name,poster:x.poster_path,fundo:x.backdrop_path,sinopse:x.overview,ano:(x.release_date||x.first_air_date||'').slice(0,4),generos:x.genre_ids||(x.genres||[]).map(g=>g.id)});
function card(i){const k=i.tipo+':'+i.id;itens.set(k,i);
 return `<button class="card" data-k="${k}">${i.poster?`<img loading="lazy" src="${IMG}w342${i.poster}" alt="">`:'<span class="ph"></span>'}${esc(i.titulo)}<small>${i.ano} ${i.tipo=='tv'?'Série':'Filme'}${i.quem?', por '+esc(i.quem):''}</small></button>`}
function fileira(nome,l,id){let s=id&&$('#'+id);if(!s){s=document.createElement('section');if(id)s.id=id;$('#rows').append(s)}
 s.innerHTML=`<h2>${nome}</h2><div class="row">${l.map(card).join('')||'<small>Nada por aqui ainda. Abra um título para salvar.</small>'}</div>`}

/* Lista compartilhada */
let lista=[];try{lista=JSON.parse(localStorage.casaltv||'[]')}catch{}

/* Supabase: autenticação anônima + pareamento privado de dois dispositivos. */
let sbClient=null,sbUserId=null,sbPairId=null,sbProfileName=null,sbRealtime=null;
const cloudSync={get pairId(){return sbPairId},async saveItem(item,remove){
 if(!sbClient||!sbPairId||!sbUserId)return;
 const query=sbClient.from('casaltv_v2_shared_items');
 if(remove){const {error}=await query.delete().eq('couple_id',sbPairId).eq('item_id',Number(item.id)).eq('media_type',item.tipo);if(error)throw error;}
 else{const {error}=await query.upsert({couple_id:sbPairId,item_id:Number(item.id),media_type:item.tipo,item_data:item,added_by:sbUserId,updated_at:new Date().toISOString()},{onConflict:'couple_id,item_id,media_type'});if(error)throw error;}
}};
function setCloudMessage(message){const el=$('#casaltvSyncStatus');if(el)el.textContent=message;}
function ensureCloudPanel(){
 if($('#casaltvSyncPanel'))return;
 const header=document.querySelector('header');if(!header)return;
 const panel=document.createElement('section');panel.id='casaltvSyncPanel';
 panel.innerHTML=`<div class=\"casaltv-sync-box\"><strong>Sincronização do casal</strong><p id=\"casaltvSyncStatus\">Conectando ao Supabase…</p><div id=\"casaltvPairActions\" hidden><button type=\"button\" id=\"casaltvCreatePair\" class=\"p\">Criar sala do casal</button><input id=\"casaltvInviteCode\" type=\"text\" autocomplete=\"off\" maxlength=\"40\" placeholder=\"Código recebido\"><button type=\"button\" id=\"casaltvJoinPair\">Entrar com código</button></div><div id=\"casaltvInviteResult\" hidden><span>Código para o outro dispositivo:</span> <code id=\"casaltvInviteValue\"></code> <button type=\"button\" id=\"casaltvCopyInvite\">Copiar</button></div></div>`;
 const style=document.createElement('style');style.textContent=`#casaltvSyncPanel{padding:8px 16px 12px;background:var(--bg,#151515)}.casaltv-sync-box{border:1px solid #444;border-radius:8px;padding:10px;background:#202020;font-size:13px}.casaltv-sync-box p{margin:6px 0;color:#ccc}.casaltv-sync-box [hidden]{display:none!important}.casaltv-sync-box button,.casaltv-sync-box input{margin:4px 6px 4px 0;max-width:100%;font:inherit;color:#fff;background:#303030;border:1px solid #555;border-radius:6px;padding:7px 9px}.casaltv-sync-box button.p{background:#93032E;border-color:#93032E}.casaltv-sync-box code{font-weight:700;letter-spacing:1px;overflow-wrap:anywhere}`;
 document.head.append(style);header.insertAdjacentElement('afterend',panel);
 $('#casaltvCreatePair').onclick=createCloudPair;$('#casaltvJoinPair').onclick=joinCloudPair;
 $('#casaltvCopyInvite').onclick=async()=>{const code=$('#casaltvInviteValue')?.textContent||'';try{await navigator.clipboard.writeText(code);setCloudMessage('Código copiado. Envie-o para o outro dispositivo.')}catch{setCloudMessage('Selecione e copie o código exibido.')}};
}
function renderCloudPanel(){const actions=$('#casaltvPairActions'),invite=$('#casaltvInviteResult');if(!actions||!invite)return;actions.hidden=!!sbPairId||!sbClient;invite.hidden=!!sbPairId||!window.__casaltvInviteCode;if(sbPairId){actions.hidden=true;invite.hidden=true;setCloudMessage('Sincronização ativa: lista compartilhada entre os dispositivos pareados.');}}
function loadSupabaseSdk(){
 if(window.supabase?.createClient)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const existing=document.querySelector('script[data-casaltv-supabase]');
  if(existing){existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',()=>reject(Error('Não foi possível carregar a biblioteca do Supabase.')),{once:true});return;}
  const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';script.async=true;script.dataset.casaltvSupabase='1';
  const timer=setTimeout(()=>reject(Error('Tempo esgotado ao carregar a biblioteca do Supabase.')),10000);
  script.onload=()=>{clearTimeout(timer);resolve()};script.onerror=()=>{clearTimeout(timer);reject(Error('Não foi possível carregar a biblioteca do Supabase.'))};document.head.append(script);
 });
}
async function pullCloudList(){if(!sbClient||!sbPairId)return;const {data,error}=await sbClient.from('casaltv_v2_shared_items').select('item_data').eq('couple_id',sbPairId);if(error)throw error;lista=(data||[]).map(row=>row.item_data).filter(Boolean);try{localStorage.casaltv=JSON.stringify(lista)}catch{}minhas();}
async function pushLocalList(){
 if(!sbClient||!sbPairId||!sbUserId)return;
 const {data,error}=await sbClient.from('casaltv_v2_shared_items').select('item_id,media_type').eq('couple_id',sbPairId);if(error)throw error;
 const present=new Set((data||[]).map(row=>row.media_type+':'+row.item_id));
 for(const item of lista.filter(item=>!present.has(item.tipo+':'+item.id))){const {error:upsertError}=await sbClient.from('casaltv_v2_shared_items').upsert({couple_id:sbPairId,item_id:Number(item.id),media_type:item.tipo,item_data:item,added_by:sbUserId,updated_at:new Date().toISOString()},{onConflict:'couple_id,item_id,media_type'});if(upsertError)throw upsertError;}
 await pullCloudList();
}
async function loadCloudMembership(){
 const {data:{session},error:sessionError}=await sbClient.auth.getSession();if(sessionError)throw sessionError;
 if(!session){const {data,error}=await sbClient.auth.signInAnonymously();if(error)throw error;sbUserId=data.user.id;}else sbUserId=session.user.id;
 const {data:member,error}=await sbClient.from('casaltv_v2_members').select('couple_id,profile_name').eq('user_id',sbUserId).maybeSingle();if(error)throw error;
 if(!member){sbPairId=null;renderCloudPanel();setCloudMessage('Supabase conectado. Crie uma sala neste dispositivo ou entre com o código do outro.');return;}
 sbPairId=member.couple_id;sbProfileName=member.profile_name;if($('#eu')&&['Hélio','Maria'].includes(sbProfileName))$('#eu').value=sbProfileName;
 await pushLocalList();if(sbRealtime)await sbClient.removeChannel(sbRealtime);
 sbRealtime=sbClient.channel('casaltv-pair-'+sbPairId).on('postgres_changes',{event:'*',schema:'public',table:'casaltv_v2_shared_items',filter:'couple_id=eq.'+sbPairId},()=>pullCloudList().catch(error=>setCloudMessage('Falha ao atualizar a lista compartilhada: '+error.message))).subscribe();renderCloudPanel();
}
async function connectCloud(){
 ensureCloudPanel();
 try{await loadSupabaseSdk();sbClient=window.supabase.createClient(CASALTV_SUPABASE.url,CASALTV_SUPABASE.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});await loadCloudMembership();}
 catch(error){const message=String(error?.message||error);if(/casaltv_v2_|schema cache|relation .* does not exist|Could not find the table/i.test(message))setCloudMessage('Supabase respondeu, mas falta instalar a estrutura CasalTV v2 usando o SQL fornecido.');else if(/Anonymous|anonymous/i.test(message))setCloudMessage('Ative o login anônimo em Supabase → Authentication → Providers e tente novamente.');else setCloudMessage('Sincronização indisponível: '+message+'. O catálogo e a lista local continuam funcionando.');if($('#casaltvPairActions'))$('#casaltvPairActions').hidden=true;}
}
async function createCloudPair(){
 try{setCloudMessage('Criando sala…');const profile=$('#eu')?.value||'Hélio';const {data,error}=await sbClient.rpc('casaltv_v2_create_pair',{p_profile_name:profile});if(error)throw error;const code=data?.invite_code;if(!code)throw Error('O Supabase não retornou o código de pareamento.');window.__casaltvInviteCode=code;$('#casaltvInviteValue').textContent=code;$('#casaltvInviteResult').hidden=false;await loadCloudMembership();setCloudMessage('Sala criada. Compartilhe o código com o outro dispositivo.');$('#casaltvInviteResult').hidden=false;$('#casaltvInviteValue').textContent=code;}
 catch(error){setCloudMessage('Não foi possível criar a sala: '+(error.message||error));}
}
async function joinCloudPair(){
 try{const code=$('#casaltvInviteCode')?.value.trim();if(!code)throw Error('Informe o código recebido.');setCloudMessage('Entrando na sala…');const profile=$('#eu')?.value||'Maria';const {error}=await sbClient.rpc('casaltv_v2_join_pair',{p_invite_code:code,p_profile_name:profile});if(error)throw error;await loadCloudMembership();setCloudMessage('Dispositivo pareado. Lista compartilhada ativada.');}
 catch(error){setCloudMessage('Não foi possível entrar na sala: '+(error.message||error));}
}

function minhas(){fileira('Nossa lista',lista,'nl');fileira('Continuar assistindo',lista.filter(i=>i.continuar),'ca')}
async function salvar(i,remover){
 if(!i)return;
 lista=lista.filter(x=>String(x.tipo)+String(x.id)!==String(i.tipo)+String(i.id));
 if(!remover)lista.push(i);
 try{localStorage.casaltv=JSON.stringify(lista)}catch{}
 minhas();
 if(cloudSync?.pairId){
  try{await cloudSync.saveItem(i,!!remover)}
  catch(error){setCloudMessage('Salvo neste dispositivo, mas a sincronização falhou: '+(error.message||'erro desconhecido'))}
 }
};
function playerMarkup(item,details){
 playerItem=item;playerDetails=details;playerSeason=1;playerEpisode=1;
 const sources=playerSourceOptions(item);
 if(!sources.some(s=>s.id===playerSourceId)) playerSourceId=(isAnimeContent(item,details)?ANIME_DEFAULT_SOURCE:NON_ANIME_DEFAULT_SOURCE);
 if(!sources.some(s=>s.id===playerSourceId)) playerSourceId=sources[0]?.id||PLAYER_SOURCES[0].id;
 const seasons=(details.seasons||[]);
 const isTv=item.tipo==='tv';
 return `<section id="playerBox">
  <h3>Reprodutor</h3>
  <div class="player-controls">
   <select id="playerSource" aria-label="Fonte de reprodução">${sources.map(s=>`<option value="${esc(s.id)}" ${s.id===playerSourceId?'selected':''}>${esc(s.label)}${s.note?' — '+esc(s.note):''}</option>`).join('')}</select>
   ${isTv?`<select id="playerSeason" aria-label="Temporada">${seasons.map(s=>`<option value="${s.season_number}">Temporada ${s.season_number}</option>`).join('')}</select><select id="playerEpisode" aria-label="Episódio"><option value="1">Episódio 1</option></select>`:''}
   <button class="p" id="loadPlayer">Carregar player</button>
  </div>
  <p id="playerStatus">Escolha a fonte${isTv?' e o episódio':''} e carregue o player.</p>
  <iframe id="playerFrame" title="Reprodutor de vídeo" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="origin"></iframe>
 </section>`;
}
async function fillPlayerEpisodes(season){
 const sel=$('#playerEpisode'); if(!sel||!playerItem)return;
 sel.innerHTML='<option>Carregando…</option>';
 try{
  const data=await tmdb(`/tv/${playerItem.id}/season/${season}`);
  sel.innerHTML=(data.episodes||[]).map(ep=>`<option value="${ep.episode_number}">E${ep.episode_number} — ${esc(ep.name)}</option>`).join('')||'<option value="1">Episódio 1</option>';
 }catch{sel.innerHTML='<option value="1">Episódio 1</option>'}
}
async function loadPlayer(){
 if(!playerItem)return;
 const status=$('#playerStatus'),frame=$('#playerFrame');
 const sourceId=$('#playerSource')?.value||playerSourceId;
 playerSourceId=sourceId;
 const season=Number($('#playerSeason')?.value||1);
 const episode=Number($('#playerEpisode')?.value||1);
 const source=PLAYER_SOURCES.find(s=>s.id===sourceId);
 if(!source){status.textContent='Fonte inválida.';return}
 status.textContent='Preparando reprodução…';
 frame.removeAttribute('src');
 try{
  let id=String(playerItem.id),url=null;
  if(source.idType==='imdb') id=await fetchImdbId(playerItem.tipo,playerItem.id,TOKEN);
  else if(source.idType==='kinopoisk') id=await fetchKinopoiskId(playerItem.tipo,playerItem.id,TOKEN);
  if(source.async){
   url=getSourceUrl(sourceId,playerItem.tipo,id,season,episode,{},PLAYER_ACCENT,'pt');
   status.textContent='Esta fonte abre o catálogo do serviço. Procure o título dentro do player.';
  }else if(isAnimeContent(playerItem,playerDetails)&&source.supportsAnime){
   const ani=await fetchAnilistData(playerItem.titulo,'ANIME',playerItem.id);
   if(ani?.id) url=getAnimeSourceUrl(sourceId,ani.id,episode,'sub');
  }
  if(!url) url=getSourceUrl(sourceId,playerItem.tipo,id,season,episode,{},PLAYER_ACCENT,'pt');
  if(!url){status.textContent='Esta fonte não oferece uma rota compatível com este título.';return}
  frame.src=url;
  if(!source.async)status.textContent=`Carregando ${source.label} — ${playerItem.tipo==='movie'?'Filme':`T${season} E${episode}`}. Se não abrir, tente outra fonte.`;
 }catch(err){
  status.textContent=`Não foi possível preparar esta fonte: ${err.message||'erro desconhecido'}`;
 }
}
function bindPlayer(item,details){
 const source=$('#playerSource'),season=$('#playerSeason'),load=$('#loadPlayer');
 if(source)source.onchange=()=>{playerSourceId=source.value};
 if(season){season.onchange=async()=>{await fillPlayerEpisodes(season.value)};fillPlayerEpisodes(season.value||1)}
 if(load)load.onclick=loadPlayer;
}

/* Detalhes */
document.addEventListener('click',e=>{const b=e.target.closest('[data-k]');if(b)abrir(itens.get(b.dataset.k))});
document.addEventListener('click',e=>{if(e.target.closest('[data-scroll-tela]'))$('#tela')?.scrollIntoView({behavior:'smooth'});if(e.target.closest('#closeDialogError'))$('#d')?.close()});
async function abrir(i){const d=$('#d');d.innerHTML='Carregando…';if(!d.open)d.showModal();
 try{const p=`/${i.tipo}/${i.id}`,x=await tmdb(p),s=await tmdb(p+'/similar'),salvo=lista.find(l=>l.tipo+l.id==i.tipo+i.id);
  d.innerHTML=`<button id="x">Fechar</button>${x.backdrop_path?`<img src="${IMG}w780${x.backdrop_path}" alt="">`:''}${x.poster_path?`<img width="110" src="${IMG}w185${x.poster_path}" alt="">`:''}
  <h2>${esc(i.titulo)}</h2><small>${i.ano}, ${x.genres.map(g=>esc(g.name)).join(', ')}, nota ${x.vote_average.toFixed(1)}${x.runtime?`, ${x.runtime} min`:''}</small>
  <p>${esc(x.overview||'Sem sinopse em português.')}</p>${playerMarkup(i,x)}<small>${esc((x.production_companies||[]).map(c=>c.name).join(', '))}</small>
  ${(x.seasons||[]).map(t=>`<small>${esc(t.name)}: ${t.episode_count} episódios</small>`).join('')}
  <p><button class="p" id="as">Assistir</button> <button id="li">${salvo?'Remover da nossa lista':'Adicionar à nossa lista'}</button> ${salvo?`<button id="co">${salvo.continuar?'Tirar de continuar':'Continuar depois'}</button>`:''}</p>
  <h2>Semelhantes</h2><div class="row">${s.results.map(r=>card(norm(r,i.tipo))).join('')}</div>`;
  $('#x').onclick=()=>d.close();$('#as').onclick=()=>{$('#playerBox')?.scrollIntoView({behavior:'smooth',block:'center'});loadPlayer()};bindPlayer(i,x);
  $('#li').onclick=async()=>{await salvar(salvo||{...i,quem:$('#eu').value},!!salvo);abrir(i)};
  if(salvo)$('#co').onclick=async()=>{await salvar({...salvo,continuar:!salvo.continuar});abrir(i)};
 }catch{d.innerHTML='Não foi possível carregar. <button id="closeDialogError">Fechar</button>'}}

/* Busca e filtros */
let pag=1,vez=0,espera;
async function buscar(novo){const q=$('#q').value.trim(),t=$('#tipo').value,g=$('#gen').value,on=q||t||g;
 $('#busca').hidden=!on;$('#home').hidden=!!on;const v=++vez;if(!on)return;pag=novo?1:pag+1;
 const box=$('#busca .row');if(novo)box.innerHTML='Buscando…';
 try{const ts=t?[t]:['movie','tv'];
  const rs=await Promise.all(q?[tmdb(t?'/search/'+t:'/search/multi',{query:q,page:pag})]:ts.map(k=>tmdb('/discover/'+k,{page:pag,...(g&&{with_genres:g})})));
  if(v!=vez)return;
  const l=rs.flatMap((r,n)=>r.results.map(x=>norm(x,q?t:ts[n]))).filter(i=>i.tipo!='person'&&(!g||i.generos.includes(+g)));
  if(novo)box.innerHTML='';box.insertAdjacentHTML('beforeend',l.map(card).join(''));
  if(!box.children.length)box.textContent='Nenhum resultado.';
  $('#mais').hidden=!rs.some(r=>pag<r.total_pages);
 }catch{box.textContent='A busca falhou. Tente de novo.'}}
if($('#q'))$('#q').oninput=()=>{clearTimeout(espera);espera=setTimeout(()=>buscar(true),400)};
if($('#tipo'))$('#tipo').onchange=()=>buscar(true);if($('#gen'))$('#gen').onchange=()=>buscar(true);if($('#mais'))$('#mais').onclick=()=>buscar(false);

function demo(){ $('#rows').innerHTML='';
 $('#hero').style.backgroundImage='linear-gradient(150deg,#93032E,#3a0a18 50%,#151515)';
 $('#hero').innerHTML='<h3>Noite de cinema</h3><p>Prévia do design com títulos de exemplo.</p>';
 for(const n of ['Em alta','Filmes populares','Séries populares','Nossa lista']){const e=document.createElement('section');
  e.innerHTML=`<h2>${n}</h2><div class="row">${[1,2,3,4,5,6].map(i=>`<div class="card"><span class="ph" style="background:linear-gradient(160deg,#93032E${i%2?'':'88'},#242424)"></span>Exemplo ${i}<small>Título fictício</small></div>`).join('')}</div>`;$('#rows').append(e)}}
async function inicio(){
 const hero=$('#hero'),rows=$('#rows'),aviso=$('#aviso'),genre=$('#gen');
 if(!hero||!rows||!aviso||!genre)throw new Error('O Index não contém todos os elementos necessários ao catálogo.');
 demo();hero.textContent='Carregando catálogo…';rows.innerHTML='';aviso.textContent='';genre.length=1;
 ['nl','ca','rec'].forEach(id=>{const section=document.createElement('section');section.id=id;rows.append(section)});
 minhas();
 const requests=[
  ['Em alta','/trending/all/week',null],['Filmes populares','/movie/popular','movie'],
  ['Séries populares','/tv/popular','tv'],['Em cartaz','/movie/now_playing','movie'],
  ['Em breve','/movie/upcoming','movie'],['Séries em exibição','/tv/on_the_air','tv']
 ];
 const results=await Promise.allSettled(requests.map(([,path])=>tmdb(path)));
 let succeeded=0,trend=null;const failures=[];
 results.forEach((result,index)=>{
  const [name,path,type]=requests[index];
  if(result.status!=='fulfilled'){failures.push(result.reason?.message||'falha de rede');fileira(name,[]);return;}
  succeeded++;
  const items=(result.value.results||[]).map(item=>norm(item,type)).filter(item=>item.tipo!=='person');
  fileira(name,items);
  if(path==='/trending/all/week')trend=items[0]||null;
 });
 if(trend){
  itens.set(trend.tipo+':'+trend.id,trend);
  hero.style.backgroundImage=`linear-gradient(transparent 20%,var(--bg)),url(${IMG}w1280${trend.fundo||''})`;
  try{
   const genreData=await tmdb(`/genre/${trend.tipo}/list`);
   const names=(genreData.genres||[]).filter(g=>(trend.generos||[]).includes(g.id)).map(g=>g.name).join(', ');
   hero.innerHTML=`<h3>${esc(trend.titulo)}</h3><small>${trend.ano} ${esc(names)}</small><p>${esc((trend.sinopse||'').slice(0,180))}</p><div><button class="p" data-scroll-tela>Assistir</button> <button data-k="${trend.tipo}:${trend.id}">Ver detalhes</button></div>`;
  }catch{
   hero.innerHTML=`<h3>${esc(trend.titulo)}</h3><p>${esc((trend.sinopse||'').slice(0,180))}</p><button data-k="${trend.tipo}:${trend.id}">Ver detalhes</button>`;
  }
 }else{
  hero.style.backgroundImage='linear-gradient(150deg,#93032E,#3a0a18 50%,#151515)';
  hero.innerHTML=succeeded?'<h3>Catálogo parcialmente disponível</h3><p>Os títulos em alta não responderam, mas outras listas foram carregadas.</p>':'<h3>Não foi possível carregar o catálogo</h3><p>Confira a conexão com a internet e a autorização do TMDB. A tela não ficará presa no carregamento.</p>';
 }
 if(lista.length){
  const saved=lista.at(-1);
  try{const rec=await tmdb(`/${saved.tipo}/${saved.id}/recommendations`);fileira('Porque vocês salvaram '+esc(saved.titulo),(rec.results||[]).map(x=>norm(x,saved.tipo)),'rec')}catch{}
 }
 try{
  const genreResults=await Promise.all(['movie','tv'].map(type=>tmdb(`/genre/${type}/list`)));
  const allGenres=new Map(genreResults.flatMap(result=>result.genres||[]).map(item=>[item.id,item.name]));
  allGenres.forEach((name,id)=>genre.add(new Option(name,id)));
 }catch{}
 aviso.textContent=succeeded===requests.length?'':succeeded?'Algumas listas não carregaram. As demais continuam disponíveis.':'O TMDB não respondeu. Verifique o token, a conexão e o console do navegador.';
}

/* Tela: WebRTC local entre abas via BroadcastChannel (não usa Supabase). */
const eu=Math.random().toString(36).slice(2),pcs={};let canal,stream,modo;
const st=t=>$('#st').textContent=t, envia=m=>canal.postMessage(JSON.stringify({...m,de:eu}));
function par(id){pcs[id]?.close();const pc=pcs[id]=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});pc.fila=[];
 pc.onicecandidate=e=>e.candidate&&envia({para:id,ice:e.candidate});pc.ontrack=e=>$('#v').srcObject=e.streams[0];
 pc.onconnectionstatechange=()=>st({connected:'Conectado',connecting:'Conectando…',disconnected:'Conexão caiu',failed:'Falha na conexão'}[pc.connectionState]||'Aguardando');return pc}
function entrar(){canal=new BroadcastChannel('tela-'+CASAL);canal.onmessage=async e=>{const m=JSON.parse(e.data);
  if(m.para&&m.para!=eu)return;
  if(m.ola&&modo=='tx'){const pc=par(m.de);stream.getTracks().forEach(t=>pc.addTrack(t,stream));await pc.setLocalDescription(await pc.createOffer());envia({para:m.de,sdp:pc.localDescription,nome:$('#eu').value})}
  if(m.no_ar&&modo=='rx')envia({ola:1});
  if(m.sdp){const pc=m.sdp.type=='offer'?par(m.de):pcs[m.de];await pc.setRemoteDescription(m.sdp);for(const c of pc.fila)await pc.addIceCandidate(c);
   if(m.sdp.type=='offer'){await pc.setLocalDescription(await pc.createAnswer());envia({para:m.de,sdp:pc.localDescription});setTimeout(()=>st(m.nome+' está transmitindo'),1500)}}
  if(m.ice){const pc=pcs[m.de];if(pc)pc.remoteDescription?pc.addIceCandidate(m.ice):pc.fila.push(m.ice)}
  if(m.fim&&modo=='rx'){$('#v').srcObject=null;st('A transmissão foi encerrada')}
 }}
function parar(){if(modo=='tx')envia({fim:1});stream?.getTracks().forEach(t=>t.stop());Object.values(pcs).forEach(p=>p.close());if(canal)canal.close();canal=modo=stream=null;$('#v').srcObject=null;st('Desconectado')}
$('#ini')?.addEventListener('click',async()=>{parar();
 try{stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true})}catch{return st('Captura cancelada ou não permitida.')}
 modo='tx';$('#v').muted=true;$('#v').srcObject=stream;stream.getVideoTracks()[0].onended=parar;entrar();envia({no_ar:1});st('Transmitindo, aguardando a outra pessoa')});
$('#ver')?.addEventListener('click',async()=>{parar();modo='rx';$('#v').muted=false;entrar();envia({ola:1});st('Aguardando transmissão')});
$('#fim')?.addEventListener('click',parar);
$('#eu')?.addEventListener('change',async()=>{const name=$('#eu').value;try{localStorage.setItem('casaltv.profile',name)}catch{}if(sbClient&&sbUserId){const {error}=await sbClient.rpc('casaltv_v2_update_profile',{p_profile_name:name});if(error)setCloudMessage('Nome do perfil não sincronizado: '+error.message);else sbProfileName=name;}});
if(!navigator.mediaDevices?.getDisplayMedia&&$('#ini')){$('#ini').disabled=true;$('#ini').textContent='Este aparelho não transmite a tela'}

/* ── API avançada incorporada de api.js ── */
const TMDB_BASE = "/tmdb";
const IMG_BASE = "https://image.tmdb.org/t/p";

// ── TMDB metadata language ────────────────────────────────────────────────────
// Read lazily from localStorage so it always reflects the current setting.
// Falls back to "en-US".
function getTmdbLanguage() {
  try {
    const raw = localStorage.getItem("streambert_tmdbLang");
    return raw ? JSON.parse(raw) : "pt-BR";
  } catch {
    return "pt-BR";
  }
}

// Append the language query param to a TMDB path.
function withLanguage(path) {
  const lang = getTmdbLanguage();
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}language=${lang}`;
}

const imgUrl = (path, size = "w500") =>
  path ? `${IMG_BASE}/${size}${path}` : null;

// Global auth-error callback, registered by App on mount
let _onAuthError = null;
let _onUnreachable = null;
const setApiErrorHandlers = (onAuth, onUnreachable) => {
  _onAuthError = onAuth;
  _onUnreachable = onUnreachable;
};

// ── In-memory TMDB response cache (session-scoped, cleared on page reload) ───
// Avoids redundant network calls when navigating back to the same show.
// TTL: 5 minutes
const _tmdbCache = new Map(); // key → { data, expiresAt }
const TMDB_CACHE_TTL = 5 * 60 * 1000;

/** Clears the in-memory TMDB cache and the persisted trending cache.
 * Calling this when the metadata language changes. */
function clearTmdbCache() {
  _tmdbCache.clear();
  try {
    localStorage.removeItem("streambert_trendingCache");
  } catch {}
}

// ── Request queue (max 4 concurrent TMDB fetches) ────────────────────────────
// Prevents bursts of 10-20 parallel requests from carousel/similar-rows rapid
// navigation from hammering the API and triggering rate-limit responses.
let _inflight = 0;
const MAX_INFLIGHT = 4;
const _waiters = [];

function _acquireSlot() {
  if (_inflight < MAX_INFLIGHT) {
    _inflight++;
    return Promise.resolve();
  }
  return new Promise((resolve) => _waiters.push(resolve));
}

function _releaseSlot() {
  _inflight--;
  if (_waiters.length > 0) {
    _inflight++;
    _waiters.shift()();
  }
}

const tmdbFetch = async (path, apiKey) => {
  const localizedPath = withLanguage(path);
  const cacheKey = `${apiKey}|${localizedPath}`;
  const cached = _tmdbCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  await _acquireSlot();

  let res;
  try {
    const [apiPath, queryString = ""] = localizedPath.split("?", 2);
    const proxyQuery = new URLSearchParams({ path: apiPath });
    for (const [key, value] of new URLSearchParams(queryString)) proxyQuery.append(key, value);
    res = await fetch(`${TMDB_BASE}?${proxyQuery.toString()}`, {
      headers: { Accept: "application/json" },
    });
  } catch {
    _releaseSlot();
    _onUnreachable?.();
    throw new Error("TMDB unreachable");
  } finally {
    // releaseSlot is called in the catch above for network errors;
    // for successful responses it is called immediately below, before
    // parsing, so the slot is held only during the actual in-flight
    // request, not during res.json().
  }

  _releaseSlot();

  if (res.status === 401 || res.status === 403) {
    _onAuthError?.();
    throw new Error(`TMDB ${res.status}`);
  }

  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  const data = await res.json();
  _tmdbCache.set(cacheKey, { data, expiresAt: Date.now() + TMDB_CACHE_TTL });

  // Evict stale entries to prevent unbounded memory growth
  if (_tmdbCache.size > 80) {
    const now = Date.now();
    for (const [k, v] of _tmdbCache) {
      if (now >= v.expiresAt) _tmdbCache.delete(k);
    }
  }

  return data;
};

// Documentation:
// https://vsembed.su/api/
// https://peachify.top/
// https://vidfast.vc
// https://vidlove.cc/#embed
// https://rentry.co/aetherdomains
// https://vidrift.net/docs
// https://vidnest.fun
// https://devideosrc.co/docs
// https://frembed.bar/api-docs
// https://on.kinohub.vip/

// ── Player Sources ────────────────────────────────────────────────────────────
// supportsProgress: true = executeJavaScript tracking works for this source
// cleanUserAgent:   true = load this source with the cleaned Chromium UA
//                   (default Electron UA minus the "Electron/x.y.z" and app
//                   tokens). Omit/false = Electron's untouched default UA.
//
const PLAYER_SOURCES = [
  {
    id: "vidsrc",
    label: "VidSrc",
    tag: null,
    note: null,
    supportsProgress: true,
    progressViaFrames: true, // video is in a nested iframe, needs main-process frame query
    colorParam: null, // vidsrc doesn't support color param
    langParam: "ds_lang", // ISO 639-1 language code
    params: {
      autoplay: "1"
    },
    movieUrl: (id) => `https://vsembed.su/embed/movie/${id}`,
    tvUrl: (id, season, ep) =>
      `https://vsembed.su/embed/tv/${id}/${season}/${ep}`,
  },
  {
    id: "vidfast",
    label: "Vidfast",
    tag: null,
    note: null,
    supportsProgress: true,
    cleanUserAgent: true,
    colorParam: "theme", // hex without # → e.g. "e50914"
    langParam: "sub",
    params: {
      autoPlay: "true",
      poster: "true",
      title: "true",
      pip: "hide",
    },
    movieUrl: (id) => `https://vidfast.vc/movie/${id}`,
    tvUrl: (id, season, ep) =>
      `https://vidfast.vc/tv/${id}/${season}/${ep}`,
  },
  {
    id: "vidlove",
    label: "Vidlove",
    tag: null,
    note: null,
    supportsProgress: true,
    colorParam: "primarycolor", // hex without # → e.g. "e50914"
    params: {
      autoplay: "true",
      autonext: "false",
      tour: "true",
      showNextEpisode: "false",
      hideautonext: "true",
      hidenextbutton: "true",
    },
    movieUrl: (id) => `https://player.vidlove.cc/embed/movie/${id}`,
    tvUrl: (id, season, ep) =>
      `https://player.vidlove.cc/embed/tv/${id}/${season}/${ep}`,
  },
  {
    id: "aether",
    label: "Aether",
    tag: null,
    note: "Multi Lang", // Has multiple audio languages
    supportsProgress: true,
    colorParam: null,
    langParam: null,
    params: {},
    movieUrl: (id) => `https://aether.ist/media/tmdb-movie-${id}`,
    tvUrl: (id, season, ep) =>
      `https://aether.ist/media/tmdb-tv-${id}/${season}/${ep}`,
  },
  {
    id: "vidrift",
    label: "Vidrift",
    tag: null,
    note: "Multi Lang, Anime ✓", // Has Anime sub/dub and multi language support but not with anilistId
    supportsProgress: true,
    colorParam: "brandColor",
    langParam: "sub",
    params: {
      title: "true",
      hide: "next,episodes,cast",
    },
    movieUrl: (id) => `https://embed.vidrift.net/embed/movie/${id}`,
    tvUrl: (id, season, ep) =>
      `https://embed.vidrift.net/embed/tv/${id}/${season}/${ep}`,
  },
  {
    id: "vidnest",
    label: "Vidnest",
    tag: null, // not anime-only -> works for movies/TV as well
    note: "Anime ✓",
    supportsProgress: true,
    progressViaFrames: false,
    supportsAnime: true, // has a dedicated anime route (AniList id + sub/dub)
    colorParam: null, // no accent-colour query param documented
    langParam: null,
    params: {},
    movieUrl: (id) => `https://vidnest.fun/movie/${id}`,
    tvUrl: (id, season, ep) => `https://vidnest.fun/tv/${id}/${season}/${ep}`,
    // Anime route: AniList id (not TMDB), episode number, "sub" | "dub"
    animeUrl: (anilistId, ep, lang) =>
      `https://vidnest.fun/anime/${anilistId}/${ep}/${lang}`,
  },
  {
    id: "devideosrc",
    label: "DeVideoSrc",
    tag: null,
    note: "🇩🇪",
    supportsProgress: true,
    progressViaFrames: true, // player may sit in a nested provider iframe -> main-process frame query
    skipResetGuard: true, // no quality-change reset -> don't "seek back" after a manual rewind
    idType: "imdb", // needs an IMDb ID (tt…) instead of the TMDB ID
    colorParam: "color", // hex WITH # (URLSearchParams encodes it as %23)
    colorWithHash: true,
    langParam: null,
    params: {
      autoplay: "1",
      muted: "0",
    },
    movieUrl: (id) => `https://devideosrc.co/custom/movie/${id}`,
    tvUrl: (id, season, ep) =>
      `https://devideosrc.co/custom/serial/${id}/${season}/${ep}`,
  },
  {
    id: "frembed",
    label: "Frembed",
    tag: null, // movies, TV and anime (anime uses the normal movie/serie endpoints)
    note: "🇫🇷",
    supportsProgress: true,
    progressViaFrames: true,
    skipResetGuard: true, // no quality-change reset -> don't "seek back" after a manual rewind
    colorParam: null,
    langParam: null,
    params: {},
    movieUrl: (id) => `https://frembed.uno/embed/movie/${id}`,
    tvUrl: (id, season, ep) =>
      `https://frembed.uno/embed/serie/${id}?sa=${season}&epi=${ep}`,
  },
  {
    id: "kinohub",
    label: "KinoHub",
    tag: null,
    note: "🇷🇺",
    supportsProgress: true,
    progressViaFrames: true, // player may sit in a nested iframe -> main-process frame query
    idType: "kinopoisk", // needs a Kinopoisk ID (resolved via Wikidata)
    movieOnly: true, // series support not implemented yet
    colorParam: null,
    langParam: null,
    params: {},
    movieUrl: (id) => `https://on.kinohub.vip/movie/${id}`,
  },
  {
    id: "hianime",
    label: "HiAnime",
    tag: "ANIME",
    note: null,
    supportsProgress: true,
    async: true,
    params: {},
    movieUrl: (_id) => "https://hianime.at",
    tvUrl: (_id, _season, _ep) => "https://hianime.at",
  },
];

// Sources that require a transparent webRequest intercept to load properly
const NEEDS_INTERCEPT = ["vidsrc", "devideosrc", "frembed", "kinohub"];

const getSourceUrl = (
  sourceId,
  type,
  id,
  season,
  ep,
  extraParams = {},
  // Optional: accent hex (with or without #) and subtitle ISO lang code
  accentColor = null,
  subtitleLang = null,
) => {
  const src =
    PLAYER_SOURCES.find((s) => s.id === sourceId) ?? PLAYER_SOURCES[0];
  // No usable ID yet (e.g. IMDb/Kinopoisk ID still being resolved) -> no URL
  if (!id) return null;
  // Movie-only source requested for a series -> no URL
  if (type !== "movie" && !src.tvUrl) return null;
  const baseUrl =
    type === "movie" ? src.movieUrl(id) : src.tvUrl(id, season, ep);
  const url = new URL(baseUrl);

  Object.entries(src.params || {}).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });

  // Inject accent color into the player if the source supports it
  if (accentColor && src.colorParam) {
    const hex = accentColor.replace(/^#/, "");
    url.searchParams.set(src.colorParam, src.colorWithHash ? `#${hex}` : hex);
  }

  if (subtitleLang && src.langParam) {
    url.searchParams.set(src.langParam, subtitleLang);
  }

  Object.entries(extraParams).forEach(([key, value]) => {
    if (value != null) {
      url.searchParams.set(key, value);
    }
  });

  return url.toString();
};

// ── Per-source user agent ─────────────────────────────────────────────────────
// Provided by the main process (buildCleanUserAgent() in index.js) via preload.
const CLEAN_USER_AGENT =
  (typeof window !== "undefined" && window.electron?.cleanUserAgent) || "";

// Source should be loaded with the cleaned Chromium UA
const sourceUsesCleanUa = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.cleanUserAgent ?? false;

const sourceNeedsImdb = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.idType === "imdb";

// ── TMDB -> IMDb ID conversion ────────────────────────────────────────────────
// IMDb IDs never change, so they are cached for the whole session (separately
// from the 5 min tmdbFetch cache). In-flight requests are de-duplicated.
const _imdbCache = new Map(); // "movie:123" -> "tt0123456"
const _imdbPending = new Map(); // "movie:123" -> Promise<string>

/**
 * Resolve the IMDb ID for a TMDB movie / TV show.
 * @param {"movie"|"tv"} type
 * @param {number|string} tmdbId
 * @param {string} apiKey
 * @returns {Promise<string>} e.g. "tt0133093" (rejects if TMDB has none)
 */
function fetchImdbId(type, tmdbId, apiKey) {
  const kind = type === "movie" ? "movie" : "tv";
  const key = `${kind}:${tmdbId}`;
  if (_imdbCache.has(key)) return Promise.resolve(_imdbCache.get(key));
  if (_imdbPending.has(key)) return _imdbPending.get(key);

  const p = tmdbFetch(`/${kind}/${tmdbId}/external_ids`, apiKey)
    .then((data) => {
      const imdb = data?.imdb_id;
      if (!imdb || !/^tt\d+$/.test(imdb)) {
        throw new Error(`No IMDb ID found for TMDB ${kind} ${tmdbId}`);
      }
      _imdbCache.set(key, imdb);
      return imdb;
    })
    .finally(() => _imdbPending.delete(key));
  _imdbPending.set(key, p);
  return p;
}

// Which ID a source expects: "tmdb" (default) | "imdb" | "kinopoisk"
const sourceIdType = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.idType ?? "tmdb";

const sourceNeedsKinopoisk = (sourceId) =>
  sourceIdType(sourceId) === "kinopoisk";

// Source can only play movies (no series route yet)
const sourceIsMovieOnly = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.movieOnly ?? false;

// ── TMDB -> Kinopoisk ID conversion (via Wikidata) ────────────────────────────
// Wikidata properties: P2603 Kinopoisk film ID, P4947 TMDB movie ID,
// P4983 TMDB TV series ID, P345 IMDb ID.
// Kinopoisk IDs never change -> cached for the whole session, in-flight
// requests are de-duplicated.
const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";
const _kpCache = new Map(); // "movie:123" -> "5494049"
const _kpPending = new Map(); // "movie:123" -> Promise<string>

// value is validated by the callers (digits / tt+digits) before interpolation
async function _wikidataKinopoisk(prop, value) {
  const query = `SELECT ?kp WHERE { ?item wdt:${prop} "${value}" . ?item wdt:P2603 ?kp . } LIMIT 1`;
  const res = await fetch(
    `${WIKIDATA_SPARQL}?format=json&query=${encodeURIComponent(query)}`,
  );
  if (!res.ok) throw new Error(`Wikidata ${res.status}`);
  const data = await res.json();
  const kp = data?.results?.bindings?.[0]?.kp?.value;
  return /^\d+$/.test(kp ?? "") ? kp : null;
}

/**
 * Resolve the Kinopoisk ID for a TMDB movie / TV show via Wikidata.
 * 1st try: TMDB ID, 2nd try (fallback): IMDb ID.
 * @returns {Promise<string>} e.g. "5494049" (rejects if Wikidata has none)
 */
function fetchKinopoiskId(type, tmdbId, apiKey) {
  const kind = type === "movie" ? "movie" : "tv";
  const key = `${kind}:${tmdbId}`;
  if (_kpCache.has(key)) return Promise.resolve(_kpCache.get(key));
  if (_kpPending.has(key)) return _kpPending.get(key);

  const p = (async () => {
    if (!/^\d+$/.test(String(tmdbId))) {
      throw new Error(`Invalid TMDB id ${tmdbId}`);
    }
    const tmdbProp = kind === "movie" ? "P4947" : "P4983";
    let kp = await _wikidataKinopoisk(tmdbProp, String(tmdbId));
    if (!kp) {
      // Fallback: some Wikidata items only carry the IMDb ID
      const imdb = await fetchImdbId(kind, tmdbId, apiKey).catch(() => null);
      if (imdb && /^tt\d+$/.test(imdb)) {
        kp = await _wikidataKinopoisk("P345", imdb);
      }
    }
    if (!kp) throw new Error(`No Kinopoisk ID found for TMDB ${kind} ${tmdbId}`);
    _kpCache.set(key, kp);
    return kp;
  })().finally(() => _kpPending.delete(key));
  _kpPending.set(key, p);
  return p;
}

const sourceSupportsProgress = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.supportsProgress ?? false;

const sourceProgressViaFrames = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.progressViaFrames ?? false;

const sourceSkipsResetGuard = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.skipResetGuard ?? false;

const sourceIsAsync = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.async ?? false;

// Source has its own anime route (AniList id + sub/dub) but is not anime-only
const sourceSupportsAnime = (sourceId) =>
  PLAYER_SOURCES.find((s) => s.id === sourceId)?.supportsAnime ?? false;

// Source is usable for anime: anime-only (tagged) or anime-capable
const sourceIsAnimeCapable = (sourceId) => {
  const src = PLAYER_SOURCES.find((s) => s.id === sourceId);
  return !!(src && (src.tag || src.supportsAnime));
};

/**
 * Build the anime-route URL for sources that support it (e.g. Vidnest).
 * @param {string} sourceId
 * @param {number|string} anilistId AniList media id of the season/movie
 * @param {number|string} episode   episode number inside that AniList entry
 * @param {"sub"|"dub"} dubMode
 * @returns {string|null} null if the source has no anime route or id is missing
 */
const getAnimeSourceUrl = (
  sourceId,
  anilistId,
  episode,
  dubMode = "sub",
  extraParams = {},
) => {
  const src = PLAYER_SOURCES.find((s) => s.id === sourceId);
  if (!src?.animeUrl || !anilistId || !episode) return null;
  const url = new URL(
    src.animeUrl(anilistId, episode, dubMode === "dub" ? "dub" : "sub"),
  );
  Object.entries(src.params || {}).forEach(([k, v]) =>
    url.searchParams.set(k, v),
  );
  Object.entries(extraParams).forEach(([k, v]) => {
    if (v != null) url.searchParams.set(k, v);
  });
  return url.toString();
};

// Return the next non-async source after `currentId` in PLAYER_SOURCES order
const getNextNonAsyncSource = (currentId) => {
  const nonAsync = PLAYER_SOURCES.filter((s) => !s.async);
  if (nonAsync.length === 0) return null;
  const idx = nonAsync.findIndex((s) => s.id === currentId);
  // If currentId is itself non-async, return the next one (wrap around).
  // If currentId is async (e.g. HiAnime), just return the first non-async.
  if (idx < 0) return nonAsync[0].id;
  return nonAsync[(idx + 1) % nonAsync.length].id;
};

// ── AniList API (anime metadata) ──────────────────────────────────────────────
const ANILIST_API = "https://graphql.anilist.co";

// Strip "(Source: ...)", "Note: ..." and similar attribution lines from AniList descriptions
const cleanAnilistDescription = (desc) => {
  if (!desc) return desc;
  // Remove HTML by stripping all < and > characters and anything between them.
  // Splitting on < and dropping the tag portion of each chunk is immune to
  // unclosed/malformed tags and avoids any regex that starts with "<" (which
  // static analysers flag as potentially incomplete).
  let clean = desc
    .split("<")
    .map((chunk, i) => (i === 0 ? chunk : chunk.slice(chunk.indexOf(">") + 1)))
    .join("")
    .replace(/>/g, "");
  // Remove everything from "(Source:" onwards (including multi-line variants)
  clean = clean.replace(/\(Source:[^)]*\)/gi, "");
  // Remove "Note: ..." sentences/paragraphs at the end
  clean = clean.replace(/\bNote:[^\n]*/gi, "");
  // Remove trailing whitespace, newlines, punctuation left over
  clean = clean.replace(/[\s\n]+$/, "").trim();
  return clean;
};

const ANILIST_QUERY = `
query ($search: String, $type: MediaType) {
  Media(search: $search, type: $type, sort: SEARCH_MATCH) {
    id
    idMal
    title { romaji english native }
    description(asHtml: false)
    coverImage { extraLarge large }
    bannerImage
    genres
    averageScore
    episodes
    status
    season
    seasonYear
    studios(isMain: true) { nodes { name } }
    startDate { year month }
    relations {
      edges {
        relationType
        node {
          id
          type
          format
          title { romaji english }
          episodes
          startDate { year month }
          seasonYear
        }
      }
    }
  }
}`;

// ── AniList cache (localStorage + in-memory) ──────────────────────────────────
const ANILIST_CACHE_KEY = "streambert_anilistCache";
const ANILIST_CACHE_TTL = 1000 * 60 * 60 * 24 * 7; // 7 days

// loaded once on first use, flushed to localStorage on write.
let _anilistCache = null;

function getAnilistCache() {
  if (_anilistCache) return _anilistCache;
  try {
    const raw = localStorage.getItem(ANILIST_CACHE_KEY);
    _anilistCache = raw ? JSON.parse(raw) : {};
  } catch {
    _anilistCache = {};
  }
  // Evict stale entries once on load
  const now = Date.now();
  for (const key of Object.keys(_anilistCache)) {
    if (now - _anilistCache[key].ts > ANILIST_CACHE_TTL) {
      delete _anilistCache[key];
    }
  }
  return _anilistCache;
}

let _anilistFlushTimer = null;
function flushAnilistCache() {
  if (_anilistFlushTimer) clearTimeout(_anilistFlushTimer);
  _anilistFlushTimer = setTimeout(() => {
    _anilistFlushTimer = null;
    try {
      localStorage.setItem(ANILIST_CACHE_KEY, JSON.stringify(_anilistCache));
    } catch {}
  }, 500);
}

// tmdbId is used as the cache key (unique per show) while title is used for the AniList search query.
const fetchAnilistData = async (
  title,
  type = "ANIME",
  tmdbId = null,
) => {
  const cacheKey = tmdbId
    ? `${type}__tmdb_${tmdbId}`
    : `${type}__${title.toLowerCase().trim()}`;

  const cache = getAnilistCache();
  const entry = cache[cacheKey];
  if (entry && Date.now() - entry.ts <= ANILIST_CACHE_TTL) {
    // Sanity-check: make sure cached data actually belongs to this title.
    const cachedTitles = [
      entry.data?.title?.romaji,
      entry.data?.title?.english,
      entry.data?.title?.native,
    ]
      .filter(Boolean)
      .map((t) => t.toLowerCase());
    const searchTitle = title.toLowerCase();
    const isMismatch =
      entry.data !== null &&
      cachedTitles.length > 0 &&
      !cachedTitles.some(
        (t) => t.includes(searchTitle) || searchTitle.includes(t),
      );
    if (!isMismatch) return entry.data;
    // Mismatch detected
    delete cache[cacheKey];
    flushAnilistCache();
  }

  try {
    const res = await fetch(ANILIST_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query: ANILIST_QUERY,
        variables: { search: title, type },
      }),
    });
    const json = await res.json();
    const data = json?.data?.Media || null;

    cache[cacheKey] = { data, ts: Date.now() };
    flushAnilistCache();

    return data;
  } catch {
    if (entry) return entry.data;
    return null;
  }
};

/**
 * Build an ordered list of seasons from AniList data.
 * AniList represents each season of a series as a separate Media entry
 * linked by SEQUEL/PREQUEL relations. This function walks the SEQUEL chain
 * starting from the fetched entry and returns seasons sorted by air date.
 *
 * Returns: [{ seasonNum, title, episodes, year, month }]
 */
const buildAnilistSeasons = (anilistData) => {
  if (!anilistData) return null;

  const main = {
    id: anilistData.id,
    title:
      anilistData.title?.english ||
      anilistData.title?.romaji ||
      anilistData.title?.native,
    episodes: anilistData.episodes || null,
    year: anilistData.startDate?.year || anilistData.seasonYear || 9999,
    month: anilistData.startDate?.month || 0,
  };

  // Collect direct TV-format sequels from relations
  const sequels = (anilistData.relations?.edges || [])
    .filter(
      (e) =>
        e.relationType === "SEQUEL" &&
        e.node.type === "ANIME" &&
        (e.node.format === "TV" || e.node.format === "TV_SHORT"),
    )
    .map((e) => ({
      id: e.node.id,
      title: e.node.title?.english || e.node.title?.romaji,
      episodes: e.node.episodes || null,
      year: e.node.startDate?.year || e.node.seasonYear || 9999,
      month: e.node.startDate?.month || 0,
    }));

  const all = [main, ...sequels].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month,
  );

  return all.map((s, i) => ({ seasonNum: i + 1, ...s }));
};

// TMDB genre ID 16 = Animation. Treat it as anime when origin_country includes JP or language is jp
const isAnimeContent = (item, details) => {
  const d = details || item;
  const lang = d.original_language;
  const countries = d.origin_country || [];
  const genreIds = d.genre_ids || (d.genres || []).map((g) => g.id);
  const hasAnimation = genreIds.includes(16);
  return hasAnimation && (lang === "ja" || countries.includes("JP"));
};

// Default sources
const ANIME_DEFAULT_SOURCE = "hianime";
const NON_ANIME_DEFAULT_SOURCE = "vidrift";

// ── Episode Group fetch (localStorage + in-memory cache, 7-day TTL) ─────────
// Episode groups almost never change -> cache aggressively across sessions.
const EG_CACHE_KEY = "streambert_episodeGroupCache";
const EG_CACHE_TTL = 1000 * 60 * 60 * 24 * 7; // 7 days

let _egCache = null;

function getEgCache() {
  if (_egCache) return _egCache;
  try {
    const raw = localStorage.getItem(EG_CACHE_KEY);
    _egCache = raw ? JSON.parse(raw) : {};
  } catch {
    _egCache = {};
  }
  // Evict stale entries once on load
  const now = Date.now();
  for (const key of Object.keys(_egCache)) {
    if (now - _egCache[key].ts > EG_CACHE_TTL) delete _egCache[key];
  }
  return _egCache;
}

let _egFlushTimer = null;
function flushEgCache() {
  if (_egFlushTimer) clearTimeout(_egFlushTimer);
  _egFlushTimer = setTimeout(() => {
    _egFlushTimer = null;
    try {
      localStorage.setItem(EG_CACHE_KEY, JSON.stringify(_egCache));
    } catch {}
  }, 500);
}

const fetchEpisodeGroup = async (groupId, apiKey) => {
  const cache = getEgCache();
  const entry = cache[groupId];
  if (entry && Date.now() - entry.ts <= EG_CACHE_TTL) return entry.data;

  const data = await tmdbFetch(`/tv/episode_group/${groupId}`, apiKey);
  cache[groupId] = { data, ts: Date.now() };
  flushEgCache();
  return data;
};



  /* Inicialização pública do Motor Web. O catálogo não aguarda o Supabase. */
  let booted=false;
  async function init(){
    if(booted)return window.CasalTVMotor;
    booted=true;
    const required=['#eu','#q','#tipo','#gen','#aviso','#busca .row','#mais','#home','#hero','#rows','#tela','#v','#st','#ini','#ver','#fim','#d'];
    const missing=required.filter(selector=>!document.querySelector(selector));
    if(missing.length){const notice=document.querySelector('#aviso')||document.body.appendChild(document.createElement('p'));notice.textContent='Index incompatível com o Motor Web. Elementos ausentes: '+missing.join(', ');console.error('[CasalTV] Elementos obrigatórios ausentes:',missing);return window.CasalTVMotor;}
    try{
      const catalogue=inicio().catch(error=>{const hero=$('#hero');if(hero)hero.innerHTML='<h3>Falha ao iniciar o catálogo</h3><p>'+esc(error.message||'Erro desconhecido')+'</p>';$('#aviso').textContent='O catálogo encontrou um erro de inicialização. Consulte o console.';console.error('[CasalTV] Falha no catálogo:',error);});
      connectCloud();
      await catalogue;
    }catch(error){$('#hero').textContent='Não foi possível iniciar o CasalTV.';$('#aviso').textContent=error.message||'Erro inesperado.';console.error('[CasalTV] Falha de inicialização:',error);}
    return window.CasalTVMotor;
  }
  window.CasalTVMotor={version:CASALTV_ENGINE_VERSION,supabaseConfig:{url:CASALTV_SUPABASE.url,publishableKey:CASALTV_SUPABASE.publishableKey},init,search:buscar,openTitle:abrir,refresh:minhas,getCatalogItem:key=>itens.get(key)||null,getSyncStatus:()=>({connected:!!sbClient,userId:sbUserId,pairId:sbPairId,profileName:sbProfileName}),stopScreenShare:parar};
  window.CasalTVEngine=window.CasalTVEngine||class CasalTVEngineBridge{async init(){await window.CasalTVMotor.init();return this;}};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
