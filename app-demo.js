import{an as L,bu as H,bv as V,bw as W,aJ as Z,aK as J,a_ as X,aQ as j,f as ee,t as ie,aZ as oe}from"./app.js";import{d as te}from"./app-growth.js";const q=864e5,F=(l,u)=>new Promise(a=>{const r=l.subscribe(u,h=>{a(h),setTimeout(()=>r())},()=>a([]))}),T=(l,u)=>l+Math.random()*(u-l),ne=`Yourv€$t parla come un amico competente: chiaro, calmo, mai paternalista.
Spieghiamo come funziona una cosa, non cosa fare con i propri soldi.
Ogni numero è un esempio ipotetico con le ipotesi scritte accanto.
Quando si parla di fisco si cita la norma e si chiude con «Informazione generale, non consulenza fiscale.»`,ae=["Frasi brevi e parole semplici","Spiegare il meccanismo con un esempio ipotetico dichiarato","Citare la norma o la fonte quando si parla di fisco","Una sola call to action per contenuto"],se=["Dire cosa comprare o vendere","Promettere o prevedere rendimenti","Nominare concorrenti","Usare numeri senza ipotesi e fonte"],le=[["ig","instagram","@yourvest.it"],["th","threads","@yourvest.it"],["li","linkedin","yourvest"],["tt","tiktok","@yourvest.it"],["fb","facebook","yourvest.it"]],re=[["Il peso dei costi","#d97706",-44,-16,"Far provare il calcolatore dei costi a chi investe in fondi ed ETF, partendo da un esempio ipotetico su 30 anni.",8],["Lancio beta su invito","#2459d1",-12,18,"Portare 300 persone nella lista d’attesa della beta prima dell’apertura.",12],["Zainetto fiscale: le scadenze","#16a34a",9,40,"Spiegare quando scadono le minusvalenze e far usare il calcolatore gratuito sul sito.",10]],ce=[["scadenza","square","scuro","Avviso · Scadenza minusvalenze","Avviso: il 31 dicembre scadono le minusvalenze più vecchie"],["numero","portrait","colore","Numero · Il peso dei costi","Esempio ipotetico: 14.200 € in meno su 30 anni con costi dell’1% all’anno"],["confronto","square","chiaro","Confronto · Con e senza costi","Esempio ipotetico: 10.000 € dopo 30 anni, con e senza costi"],["lista","portrait","scuro","Tre punti · Minusvalenze","Tre cose da sapere sulle minusvalenze"],["countdown","story","scuro","Conto alla rovescia · 31 dicembre","Giorni che mancano alla scadenza delle minusvalenze"],["sondaggio","square","chiaro","Sondaggio · Quanti broker","Sondaggio: quanti broker usi oggi?"]],de=[["area","Grafico · Andamento (esempio)","Grafico di esempio ipotetico: andamento di un portafoglio nel tempo"],["donut","Grafico · Allocazione (esempio)","Grafico di esempio ipotetico: investimenti divisi tra azioni, ETF, crypto e liquidità"]];function ue(l,u){const a=u.colors,r=document.createElement("canvas"),h=r.width=l==="area"?1200:1080,p=r.height=l==="area"?675:1350,e=r.getContext("2d"),m=e.createLinearGradient(0,0,h,p);if(m.addColorStop(0,a.main),m.addColorStop(1,a.background),e.fillStyle=m,e.fillRect(0,0,h,p),e.fillStyle=a.text,e.font=`800 56px "${u.fonts.headline}", system-ui, sans-serif`,e.fillText(l==="area"?"Andamento del portafoglio":"Dove sono i tuoi investimenti",70,120),e.fillStyle=a.neutral,e.font=`500 28px "${u.fonts.text}", system-ui, sans-serif`,e.fillText("Esempio ipotetico · Yourv€$t",70,p-60),l==="area"){const S=f=>70+f*(h-140)/23,g=p-130,v=f=>g-(.25+.5*(f/23)+.08*Math.sin(f*1.3)+.04*Math.sin(f*2.9))*(p-330);e.beginPath();for(let f=0;f<24;f++)e.lineTo(S(f),v(f));e.strokeStyle=a.accent,e.lineWidth=7,e.lineJoin="round",e.stroke(),e.lineTo(S(23),g),e.lineTo(S(0),g),e.closePath(),e.globalAlpha=.18,e.fillStyle=a.accent,e.fill(),e.globalAlpha=1}else{const S=[["Azioni",.38,a.accent],["ETF",.34,a.highlight],["Liquidità",.16,a.neutral],["Crypto",.12,a.text]];let g=-Math.PI/2;S.forEach(([v,f,A],I)=>{e.beginPath(),e.arc(h/2,560,270,g+.03,(g+=f*2*Math.PI)-.03),e.strokeStyle=A,e.lineWidth=96,e.stroke(),e.fillStyle=A,e.fillRect(110,962+I*68,30,30),e.fillStyle=a.text,e.font=`600 36px "${u.fonts.text}", system-ui, sans-serif`,e.fillText(v,164,990+I*68)})}return r}const x="Informazione generale, non consulenza fiscale.",pe=[{d:-30,t:"12:30",st:"published",n:"ig fb",p:"educazione",c:0,m:[1],x:`Quanto pesano i costi sui tuoi investimenti?

L’1% all’anno sembra poco. Su 30 anni non lo è.

Esempio ipotetico: 10.000 € al 6% lordo annuo. Con costi dell’1% all’anno arrivi a circa 43.200 € invece di 57.400 €.

Fai il conto con i tuoi numeri: calcolatore gratuito, link in bio.

#investimenti #costi #finanzapersonale`},{d:-28,t:"18:30",st:"published",n:"th li",p:"educazione",c:0,x:`TER, commissioni di gestione, costi di ingresso.

Tre voci diverse, un solo effetto: riducono quello che resta a te.

Dove trovarle? Nel KID del prodotto, alla voce «costi nel tempo». Due minuti di lettura prima di investire.`},{d:-27,t:"12:30",st:"published",n:"ig tt",p:"educazione",c:0,m:[2],x:`10.000 € dopo 30 anni: con e senza costi.

Stesso mercato, stesso rendimento lordo. Cambia solo quanto paghi ogni anno.

(Esempio ipotetico: 6% lordo annuo, costi dell’1% all’anno. Nessuna previsione, solo aritmetica.)

Salva il post per quando leggi un KID.

#etf #fondi #costi`},{d:-25,t:"08:00",st:"published",n:"li",p:"prodotto",l:!0,x:`Perché stiamo costruendo Yourv€$t.

Chi investe in Italia ha spesso due o tre broker, un piano previdenziale e un po’ di liquidità sparsa. Per avere il quadro completo servono fogli di calcolo e molta pazienza.

Vogliamo che basti uno sguardo: tutti gli investimenti in un posto solo, con le scadenze e i prospetti italiani già pronti.

La beta è su invito. La lista d’attesa è nel link.`},{d:-23,t:"18:30",st:"published",n:"th fb",p:"community",x:`Quanti broker usi oggi?

A) Uno solo
B) Due o più

Scrivilo nei commenti: ci serve per capire cosa costruire prima.`},{d:-22,t:"12:30",st:"published",n:"li th",p:"educazione",c:0,x:`Mito: «I costi li vedo sull’estratto conto».

Realtà: molti costi sono già dentro il prezzo del fondo. Non compaiono come addebito, li paghi come rendimento in meno.

Per questo conta leggere il KID, non solo i movimenti.`},{d:-20,t:"18:30",st:"published",n:"ig tt",p:"fisco",m:[3],x:`Minusvalenze: 3 cose da sapere.

1. Si usano fino al 31 dicembre del quarto anno successivo.
2. Valgono contro azioni, obbligazioni e certificati.
3. Non valgono contro i guadagni di ETF e fondi.

Salva il post per fine anno.

${x}

#minusvalenze #zainettofiscale #investimenti`},{d:-19,t:"12:30",st:"published",n:"th",p:"community",x:`Domanda seria: dove tieni traccia dei tuoi investimenti?

Foglio di calcolo, app del broker, memoria?

Raccontacelo: stiamo raccogliendo le abitudini di chi investe in Italia.`},{d:-17,t:"12:30",st:"published",n:"ig fb li",p:"educazione",c:0,m:[1],x:`Checklist prima di scegliere un fondo.

1. Leggi i costi correnti nel KID
2. Controlla se ci sono costi di ingresso o di uscita
3. Guarda l’orizzonte temporale indicato
4. Confronta con un prodotto simile
5. Fai il conto sul lungo periodo

Per l’ultimo punto c’è il calcolatore gratuito su yourvest.it

#fondi #etf #finanzapersonale`},{d:-16,t:"18:30",st:"published",n:"ig",p:"prodotto",c:0,m:[7],x:`Azioni su un broker, ETF su un altro, crypto su un exchange, liquidità in banca.

Il totale lo sai?

Su Yourv€$t li vedi insieme, divisi per tipo. La grafica è un esempio ipotetico: i numeri veri sono i tuoi.

Beta su invito: link in bio.`},{d:-14,t:"12:30",st:"published",n:"li th",p:"educazione",x:`Il fondo pensione non è solo «per la pensione».

I contributi versati si possono dedurre dal reddito entro un limite annuo fissato dalla legge.

Quanto conta per te dipende dalla tua situazione: il simulatore della previdenza su yourvest.it mostra il meccanismo.

${x}`},{d:-12,t:"18:30",st:"published",n:"ig th fb li",p:"prodotto",c:1,m:[6,7],x:`Apriamo la lista d’attesa della beta.

Yourv€$t mette tutti i tuoi investimenti in un posto solo: azioni, ETF, crypto e liquidità, da ogni broker.

Entriamo a piccoli gruppi, per ascoltare chi la usa.

Le grafiche sono esempi ipotetici.`,v:{threads:`La lista d’attesa della beta è aperta.

Tutti i tuoi investimenti in un posto solo, da ogni broker. Entriamo a piccoli gruppi, per ascoltare chi la usa.`},l:!0},{d:-10,t:"12:30",st:"published",n:"ig tt",p:"prodotto",c:1,m:[6],x:`Com’è andato il tuo portafoglio quest’anno?

Se per rispondere devi aprire tre app, non sei solo.

Con Yourv€$t lo vedi in un grafico unico. Quello nell’immagine è un esempio ipotetico: niente previsioni, solo i tuoi dati messi in ordine.

Beta su invito, link in bio.

#portafoglio #investimenti`},{d:-9,t:"18:30",st:"published",n:"th",p:"community",c:1,x:`Cosa vorresti vedere per prima cosa quando apri un’app per i tuoi investimenti?

Totale, andamento, scadenze, altro?

Le risposte finiscono dritte nella lista delle cose da costruire.`},{d:-7,t:"12:30",st:"published",n:"ig li fb",p:"fisco",m:[0],x:`Le minusvalenze hanno una scadenza.

Le perdite realizzate si possono usare per compensare guadagni futuri, ma solo fino al 31 dicembre del quarto anno successivo.

Dopo quella data si perdono.

Controlla le tue con il calcolatore gratuito su yourvest.it

${x}

#minusvalenze #zainettofiscale`},{d:-6,t:"18:30",st:"published",n:"li th",p:"prodotto",c:1,x:`Tre cose che la beta fa già.

1. Unisce i conti di più broker
2. Mostra il totale per tipo di investimento
3. Tiene il calendario delle scadenze

Tre cose in arrivo: prospetti di fine anno, previdenza, più broker collegati.

Lista d’attesa su yourvest.it`},{d:-4,t:"12:30",st:"published",n:"fb li th",p:"educazione",x:`ETF ad accumulazione o a distribuzione?

Accumulazione: i proventi restano dentro il fondo e vengono reinvestiti.
Distribuzione: i proventi ti arrivano sul conto.

Non ce n’è uno migliore in assoluto: dipende da cosa ti serve e da quando.`},{d:-3,t:"18:30",st:"published",n:"ig tt",p:"community",c:1,m:[5],nm:!0,x:`Sondaggio veloce.

Un solo broker o più di uno?

A o B nei commenti: ci aiuta a decidere cosa costruire prima.`},{d:-1,t:"12:30",st:"published",n:"li fb",p:"prodotto",c:1,nm:!0,l:!0,x:`Aggiornamento dalla beta.

Questa settimana abbiamo lavorato su una cosa sola: importare i movimenti da un file del broker senza doverli ritoccare a mano.

È la parte meno visibile e quella che fa risparmiare più tempo.

Se vuoi provarla tra i primi, la lista d’attesa è nel link.`},{d:-2/24,st:"scheduled",n:"ig th",p:"fisco",m:[4],x:`Quanti giorni mancano al 31 dicembre?

È la data in cui scadono le minusvalenze più vecchie del tuo zainetto fiscale: quelle del quarto anno precedente.

Nelle storie trovi il conto alla rovescia.

${x}`},{d:1,t:"12:30",st:"scheduled",n:"li th fb",p:"educazione",x:`PAC: cos’è e come funziona.

Un piano di accumulo è un versamento periodico, sempre uguale, nello stesso strumento.

1. Scegli l’importo
2. Scegli la frequenza
3. Lasci lavorare il tempo

Non elimina il rischio: lo distribuisce nel tempo.`},{d:2,t:"18:30",st:"scheduled",n:"ig tt",p:"prodotto",c:1,m:[7],x:`Un posto solo per tutto.

Azioni, ETF, crypto, liquidità: ogni cosa nel suo colore, il totale in alto.

(La grafica è un esempio ipotetico.)

La beta è su invito: link in bio.

#portafoglio #investimenti`},{d:4,t:"12:30",st:"scheduled",n:"ig fb li",p:"fisco",m:[3],x:`Zainetto fiscale: cos’è?

È il nome con cui si indicano le minusvalenze accumulate e non ancora usate.

Ogni perdita ha la sua data di scadenza. Ricordarle tutte a memoria è difficile: per questo le mettiamo in calendario.

${x}

#zainettofiscale #minusvalenze`},{d:6,t:"18:30",st:"scheduled",n:"th",p:"community",c:1,x:`Venerdì rispondiamo alle domande sulla beta.

Scrivile qui sotto: funzioni, broker supportati, tempi. Rispondiamo a tutte, anche a quelle scomode.`},{d:9,t:"12:30",st:"scheduled",n:"ig th fb li",p:"fisco",c:2,m:[0],x:`Da oggi parliamo di scadenze.

Per qualche settimana spieghiamo come funzionano le minusvalenze: quando nascono, contro cosa si usano, quando si perdono.

Si parte dalla data che conta: il 31 dicembre.

${x}`},{d:11,t:"18:30",st:"scheduled",n:"ig tt",p:"fisco",c:2,m:[4],x:`Ogni anno, il 31 dicembre, una parte delle minusvalenze scade.

Il calcolatore gratuito su yourvest.it ti mostra quali sono le tue e quando scadono.

Nelle storie trovi il conto alla rovescia.

${x}

#minusvalenze #scadenze`},{d:13,t:"12:30",st:"scheduled",n:"li",p:"educazione",x:`Rischio e volatilità non sono la stessa cosa.

La volatilità misura quanto oscilla un prezzo. Il rischio è non avere i soldi quando ti servono.

Un investimento può oscillare molto ed essere adatto a un obiettivo lontano, oppure oscillare poco ed essere inadatto a uno vicino.

Prima l’orizzonte, poi lo strumento.`},{d:3,t:"12:30",st:"review",n:"li th fb",p:"educazione",x:`Interesse composto, spiegato semplice.

Gli interessi di un anno producono a loro volta interessi l’anno dopo.

Esempio ipotetico: 5.000 € al 5% annuo diventano circa 8.100 € in 10 anni e circa 13.300 € in 20, senza aggiungere nulla.

Il tempo conta più dell’importo.`,k:["Aggiungerei che il 5% è lordo e che non è una previsione."]},{d:5,t:"18:30",st:"review",n:"ig tt",p:"prodotto",c:1,m:[6],x:`Dietro le quinte della beta.

Matteo mostra in 30 secondi come si importa un file del broker.

Nessun trucco: carichi, controlli, confermi.

Il video è in arrivo. Intanto la lista d’attesa è nel link in bio.`,k:["Manca la copertina del reel: la prepariamo in Modelli?","Girato previsto per giovedì, poi aggiorno il testo."]},{d:10,t:"12:30",st:"review",n:"th li",p:"community",c:2,x:`Qual è la cosa che rimandi sempre quando si parla di investimenti?

Controllare i costi, mettere ordine tra i conti, guardare le scadenze?

Diccelo: la prossima serie di post parte da lì.`},{d:0,st:"draft",n:"li",p:"educazione",x:`Obbligazioni: cedola, scadenza, prezzo.

Tre parole per capire come funziona un titolo di Stato.

(Da completare: un esempio ipotetico con numeri tondi.)`,k:["Rimandato in bozza: il titolo promette troppo, riscriviamolo come domanda."]},{d:0,st:"draft",n:"li",p:"prodotto",c:1,x:`Cosa abbiamo imparato dalle prime settimane di beta.

(Da scrivere dopo la riunione di venerdì: tre punti, uno per riga.)`},{d:0,st:"draft",n:"th",p:"educazione",x:`Glossario in una riga: lo spread denaro-lettera.

È la differenza tra il prezzo di acquisto e quello di vendita di uno strumento nello stesso momento. Più è ampia, più costa entrare e uscire.`},{d:0,st:"draft",n:"ig fb",p:"fisco",c:2,m:[0],x:`Minusvalenze ed ETF: l’errore più comune.

Molti pensano di poter usare le perdite per compensare i guadagni di un ETF. Non funziona così: quei guadagni sono redditi di capitale, le minusvalenze compensano solo i redditi diversi.

${x}`},{d:-74,t:"12:30",st:"published",n:"ig li",p:"educazione",m:[1],x:`Il costo che non vedi è quello che paghi più a lungo.

Le commissioni annue si calcolano su tutto il capitale, ogni anno, anche quando il mercato scende.

Leggi il documento informativo: il numero da cercare è il TER.

Salva il post per ritrovarlo.

#costi #investimenti`},{d:-88,t:"18:30",st:"published",n:"ig th",p:"educazione",m:[5],x:`Prima di investire: il fondo per gli imprevisti.

È la somma che copre le spese di qualche mese senza toccare gli investimenti.

Quanto dev’essere grande dipende dalle tue spese fisse e da quanto è stabile il tuo reddito.`},{d:-5,t:"18:30",st:"stopped",n:"ig th",p:"community",m:[5],x:`Tema chiaro o tema scuro?

Stiamo scegliendo l’aspetto della beta e vogliamo il tuo parere.

A) Chiaro
B) Scuro`,k:["Fermato: aspettiamo le nuove schermate prima di chiedere."]}],me=[["recensione","Google",5,"(Esempio) Finalmente vedo tutto in un posto solo. Chiaro e semplice da usare, consigliato."],["commento","Instagram",0,"(Esempio) Quando apre la beta a tutti?"],["recensione","Trustpilot",2,"(Esempio) L’importazione del file è lenta e la prima volta non ha funzionato."]],ge=[["https://www.agenziaentrate.gov.it","Scadenze fiscali di fine anno","Verificare le date ufficiali prima di ogni post sulle scadenze."],["","Serie «Glossario in una riga»","Un termine a settimana su Threads: spread, TER, duration, cedola."],["","Reel: importare un file del broker in 30 secondi","Girare con la beta vera e oscurare gli importi. Niente dati inventati."],["https://www.covip.it","Relazione annuale COVIP sulla previdenza complementare","Solo dati citabili con fonte e anno. Niente confronti di rendimento."],["https://www.consob.it","Educazione finanziaria Consob: i costi dei prodotti","Spunto per il carosello «come leggere un KID».",!0],["","Domande ricorrenti sulla beta","Raccogliere le domande dai commenti e farne un post al mese."],["https://www.borsaitaliana.it","Glossario di Borsa Italiana","Fonte per le definizioni: riscrivere sempre con parole nostre."],["https://economiapertutti.bancaditalia.it","Economia per tutti: l’interesse composto","Base per lo spiegone sull’interesse composto.",!0],["https://www.quellocheconta.gov.it","Portale pubblico di educazione finanziaria","Guide su previdenza e investimenti: buoni spunti per i caroselli."],["https://yourvest.it","Calcolatore del peso dei costi","Ogni post della campagna sui costi rimanda qui.",!0]],fe=[["Minusvalenze: quando scadono","ready",[["Le perdite sui tuoi investimenti hanno una data di scadenza. E quasi nessuno la controlla.","Hanno una scadenza","Matteo in primo piano, guarda in camera"],["Una minusvalenza si può usare per compensare guadagni futuri fino al 31 dicembre del quarto anno successivo.","31 dicembre, quarto anno","Calendario a schermo con la data evidenziata"],["Attenzione: vale contro azioni, obbligazioni e certificati. Non contro i guadagni di ETF e fondi.","Non contro ETF e fondi","Due colonne: sì e no"],["Sul sito c’è un calcolatore gratuito che ti dice quali sono le tue. Informazione generale, non consulenza fiscale.","Calcolatore gratuito","Schermata del calcolatore su yourvest.it"]]],["Quanto pesano i costi in 30 anni","script",[["L’uno per cento all’anno sembra niente. Facciamo il conto.","Solo l’1%?","Matteo alla scrivania"],["Esempio ipotetico: diecimila euro al sei per cento lordo per trent’anni. Senza costi, circa cinquantasettemila.","Esempio ipotetico","Grafica «Confronto» dalla libreria"],["Con costi dell’uno per cento all’anno, circa quarantatremila. La differenza è tutta lì.","Stesso mercato, meno a te","Le due barre a confronto"]]],["Importare un file del broker in 30 secondi","idea",[["Carichi il file, controlli le righe, confermi. Fine.","Tre passaggi","Registrazione dello schermo della beta, importi oscurati"]]]];let B=null;function ze(l){return B??(B=ve(l).finally(()=>{B=null}))}async function ve(l){var P,N,O,R,G,U;const u=Date.now(),a=l.me.id,r=(o,i)=>{if(!i)return new Date(u+o*q).toISOString();const t=new Date(u);t.setDate(t.getDate()+o);const[n,s]=i.split(":").map(Number);return t.setHours(n,s,0,0),t.toISOString()},h=o=>ie(r(o)).slice(0,10),p=(o,i)=>l.put(o,i.id,i),e=(await F(l,"brands")).sort((o,i)=>(o.createdAt||"").localeCompare(i.createdAt||""))[0],m=(e==null?void 0:e.id)||"yourvest",S=o=>!o.brandId||o.brandId===m;if((await F(l,"posts")).some(S))return;const g={...L,...e==null?void 0:e.kit,colors:{...L.colors,...(P=e==null?void 0:e.kit)==null?void 0:P.colors},fonts:{...L.fonts,...(N=e==null?void 0:e.kit)==null?void 0:N.fonts}},v={name:"Yourv€$t",handle:"@yourvest.it",site:"yourvest.it",createdAt:r(-32),...e,id:m,kit:{...g,rules:g.rules||ne,voiceDo:(O=g.voiceDo)!=null&&O.length?g.voiceDo:ae,voiceDont:(R=g.voiceDont)!=null&&R.length?g.voiceDont:se,filledBy:g.filledBy||"Dati di esempio",filledAt:g.filledAt||r(-31)},goal:(e==null?void 0:e.goal)||20,pillars:(G=e==null?void 0:e.pillars)!=null&&G.length?e.pillars:W,snippets:(e==null?void 0:e.snippets)??V,slots:(e==null?void 0:e.slots)??H};await p("brands",v);const f=(await F(l,"accounts")).filter(S),A={};for(const[o,i,t]of le){const n=((U=f.find(s=>s.network===i))==null?void 0:U.id)||"demo-acc-"+o;A[o]={id:n,network:i},n.startsWith("demo-")&&await p("accounts",{id:n,brandId:m,network:i,name:v.name,handle:t,createdAt:r(-31)})}const I=re.map(([o,i,t,n,s,c],d)=>({id:"demo-camp-"+(d+1),brandId:m,name:o,color:i,start:h(t),end:h(n),goal:s,target:c,utm:["peso_dei_costi","beta_invito","zainetto_scadenze"][d],createdAt:r(t-3),author:a}));for(const o of I)await p("campaigns",o);const D=new Date(u).getFullYear(),Y={scadenza:{data:`31 dicembre ${D}`,titolo:`Ultimo giorno per usare le *perdite del ${D-4}*`},countdown:{giorni:String(Math.max(1,Math.ceil((new Date(D,11,31).getTime()-u)/q))),titolo:`alla scadenza delle *minusvalenze del ${D-4}*`}},M=[],E=[],$=async(o,i,t,n)=>{const s=await l.upload(await oe(o),"image/png"),c=E.length,d={id:"demo-media-"+(c+1),brandId:m,assetId:s.id,kind:"image",name:i,alt:t,source:n,size:`${o.width}×${o.height}`,createdAt:r(-31+c*3),author:a};return M.push({assetId:s.id,alt:t}),E.push(d),await p("media",d),d};for(const[o,i,t,n,s]of ce){const c=Z(o),d=J(c,i,t);Object.assign(d.fields,Y[o]);const{canvas:y}=await X(c,d,v.kit,v.name,l.assetUrl),b=await $(y,`${n} · ${j[i].label}`,s,"template");await p("designs",{id:"demo-design-"+E.length,brandId:m,name:n,design:d,assetId:b.assetId,createdAt:b.createdAt,updatedAt:b.createdAt,author:a})}for(const[o,i,t]of de)await $(ue(o,v.kit),i,t,"upload");const w=[[new Date(u).toISOString(),"ha caricato i dati di esempio",v.name]];E.forEach(o=>w.push([o.createdAt,"ha aggiunto alla libreria",o.name]));for(const[o,i]of pe.entries()){const t=i.st==="draft"?null:r(i.d,i.t),n=new Date(Math.min(u-q,t?new Date(t).getTime()-3*q:u-(o%5+1)*q)).toISOString(),s=i.st==="published",c=i.n.split(" ").map(z=>A[z]),d=i.c==null?null:I[i.c],y=(i.m||[]).map(z=>M[z]),b=Math.round(T(600,1900)*Math.max(.7,1+(30+i.d)/45)*(y.length?1.3:.75)),_=i.p==="educazione"||i.p==="fisco"?1.6:1,K={reach:b,likes:Math.round(b*T(.035,.06)),comments:Math.round(b*T(.004,.012)),saves:Math.round(b*T(.01,.025)*_),shares:Math.round(b*T(.004,.012)),at:new Date(Math.min(u,new Date(t||u).getTime()+2*q)).toISOString()},C={num:100+o+1,id:"demo-post-"+String(o+1).padStart(2,"0"),brandId:m,text:i.x,variants:i.v||{},link:i.l?"https://yourvest.it":"",accounts:c.map(z=>z.id),media:y,status:i.st,when:t,author:a,createdAt:n,updatedAt:s?t:n,publishedAt:s?t:null,...s&&!i.nm?{metrics:K}:{},campaignId:(d==null?void 0:d.id)??null,pillar:i.p,utm:(d==null?void 0:d.utm)||"studio",approval:s||i.st==="scheduled"?{by:a,at:n}:null,comments:(i.k||[]).map((z,Q)=>({id:`demo-note-${o}-${Q}`,who:a,at:r(-1-Q),text:z}))};await p("posts",C);const k=ee(i.x);s?(w.push([t,"ha segnato come pubblicato",k]),C.metrics&&w.push([C.metrics.at,"ha aggiornato i numeri di",k])):i.st==="scheduled"?w.push([n,"ha programmato un post",k]):i.st==="review"&&w.push([n,"ha inviato in approvazione",k]),C.comments.forEach(z=>w.push([z.at,"ha commentato",k]))}for(const[o,[i,t,n,s]]of me.entries()){const c={id:"demo-inbox-"+(o+1),brandId:m,kind:i,source:t,who:"",...n?{stars:n}:{},text:s,reply:"",status:"todo",createdAt:r(-o-1),author:a};await p("inbox",{...c,reply:te(c,v)})}for(const[o,[i,t,n,s]]of ge.entries()){const c={id:"demo-idea-"+(o+1),brandId:m,url:i,title:t,note:n,status:s?"used":"new",createdAt:r(-2-o*3),author:a};await p("ideas",c),w.push([c.createdAt,"ha salvato l’idea",t])}for(const[o,[i,t,n]]of fe.entries()){const s={id:"demo-reel-"+(o+1),brandId:m,title:i,status:t,beats:n.map(([c,d,y])=>({text:c,screen:d,visual:y})),createdAt:r(-8-o*4),updatedAt:r(-2-o*3),author:a};await p("reels",s)}for(const[o,[i,t,n]]of w.sort((s,c)=>c[0].localeCompare(s[0])).slice(0,25).entries())await p("activity",{id:"demo-act-"+(o+1),brandId:m,at:i,who:a,action:t,target:n.slice(0,120)})}export{ze as seedDemo};
