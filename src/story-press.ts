import {center,right,serif,type Sheet} from "./story-layout";

export function pressPage(s:Sheet,title:string,lead:string) {
  const {source,date,paper,rule,frame,text,picture,stock,photo}=s;
  const id=source.variant;
  const headline={...center,bold:true},heavy={...headline,face:"Arial Black"};
  const black="#191917",cream="#ECE8D9";
  if(id==="broadcast") {
    // Vanilla uses a flattened broadcast still. Keep the lower third editable.
    paper(1280,720,"#12213C","#FFFFFF");
    if(!photo(0,0,1280,540,"00_campaign_background")) {
      text("Station",0,105,1280,225,"WORLD NEWS",148,{...headline,face:serif});
      text("Transmission",0,335,1280,60,"INTERNATIONAL SERVICE",29,center);
    }
    rule(34,30,165,56,"#AE121B");
    text("Live",34,30,165,56,"LIVE",31,heavy);
    rule(0,489,1280,84,"#B10D1D");
    text("Banner",38,489,760,84,"BREAKING NEWS",53,{bold:true});
    text("Time",850,489,390,84,"06.30  GMT",34,{...right,bold:true});
    rule(0,573,1280,147,"#F5F5F2");
    text("Headline",35,578,924,74,title,58,{bold:true,color:"#141C31"});
    text("Ticker",37,651,940,58,lead,24,{color:black});
    if(!picture("Network",stock("world_news_logo"),1000,596,250,98))
      text("Network",1000,596,250,98,"WORLD NEWS",27,{...headline,face:serif,color:black});
    return;
  }

  if(id==="cover"||id==="weekly") {
    const weekly=id==="weekly";
    paper(820,1090,weekly?"#253E47":"#101010","#FFFFFF");
    const yellow=weekly?"#F5F040":"#FFD400";
    rule(0,0,820,119,weekly?"#E52827":"#C8102E");
    text("Masthead",16,0,788,117,weekly?"Headline":source.file==="19820506_magazine_event"?"Semana Gráfica":"GENTE",weekly?106:83,
      {...headline,face:weekly?"Georgia":"Arial"});
    text("Edition",24,125,772,35,date+"                INTERNATIONAL EDITION                No. 887",18,headline);
    rule(0,166,820,525,weekly?"#577985":"#E8E4DA");
    if(!photo(25,174,770,496,"moon_falklands_map"))
      text("CoverStory",32,186,756,460,"SPECIAL\nREPORT",145,{...heavy,color:weekly?cream:black});
    rule(0,682,820,9,yellow);
    text("Headline",15,702,790,138,title,82,{...headline,color:yellow,face:"Impact"});
    text("Deck",51,843,718,89,lead,28,{...headline,face:serif});
    rule(26,955,768,2,"#F2F0EA");
    text("Inside",26,973,372,35,"THE PILOTS",25,{bold:true,color:yellow});
    text("LeftStory",26,1013,352,60,"A night landing in the teeth of a gale. Our exclusive interview.",18);
    text("Feature",423,973,362,35,"THE HOME FRONT",25,{bold:true,color:yellow});
    text("RightStory",423,1013,360,60,"Families keep a vigil on the quay as the ships come home.",18);
    return;
  }

  if(id==="tabloid") {
    paper(1000,1210,"#E7E1CB","#35362F",serif);
    rule(27,23,455,182,"#AE4536");
    text("Masthead",32,15,446,193,"Moon",152,{...headline,italic:true,color:"#F4EADA"});
    frame(494,23,477,182,"#3C3D35",4);
    text("Teaser",510,34,446,104,"SPECIAL EDITION",60,{...headline,face:"Impact"});
    text("TeaserLine",510,132,446,62,"FOUR PAGES INSIDE",29,{...headline,face:"Arial"});
    text("Edition",34,209,930,38,date+"                        Printed in London                        14p",20,center);
    rule(27,249,944,5);
    text("Headline",20,250,960,279,title,156,{...headline,face:"Impact"});
    rule(27,536,944,6);
    text("Deck",40,554,920,107,lead,42,headline);
    if(!photo(519,694,447,343,"moon_falklands_map"))
      text("PullQuote",520,698,440,315,"‘We could hear the ships before we saw them’",52,{...headline,italic:true});
    text("Byline",37,679,463,42,"By our shipping correspondent",23,{bold:true,face:"Arial"});
    text("Story",37,734,450,368,"HUNDREDS of people stood on the quay in driving rain as the first escort headed out to sea.\n\nFor ten minutes the fog lifted. Then the ships were gone. Only the harbour launch came back.",32,{leading:38});
    text("Caption",503,1040,474,64,"THE ISLANDS   •   SPECIAL REPORT",19,{...headline,face:"Arial"});
    rule(25,1129,950,59);
    text("Footer",25,1129,950,59,"EYEWITNESS REPORTS       •       PAGES 2, 3, 4 & 5",29,{...heavy,color:cream});
    return;
  }

  const gazette=id==="gazette";
  paper(1000,1410,gazette?"#FAEBD7":"#FAF9F2",black,serif);
  const logo=stock("harwich_times_masthead")||stock("07_ru_newspaper_header")||stock("world_news_logo")||stock("washington_times_herald_logo");
  if(!picture("Masthead",logo,215,24,570,94))
    text("Masthead",212,13,576,110,gazette?"Gazette":source.file.includes("clarin")?"Clarín":"Diario de la Plata",90,headline);
  text("Strap",24,28,182,72,"NATIONAL AND\nINTERNATIONAL\nEDITION",15,{...headline,face:"Arial"});
  text("Issue",790,28,182,72,"MORNING EDITION\nNo. 12,772",16,{...center,face:"Arial"});
  rule(23,126,954,2);
  text("Date",24,129,952,34,date+"             •             MARITIME NEWS             •             32 PAGES",16,{...center,face:"Arial"});
  rule(23,164,954,5);
  text("Headline",22,177,956,228,title,100,gazette?headline:heavy);
  text("Deck",53,413,894,99,lead,33,{...center,italic:true});
  rule(23,531,954,2);
  const illustrated=photo(29,552,938,378);
  if(illustrated)text("Caption",32,932,935,38,"FROM OUR CORRESPONDENT AT THE HARBOUR",16,{bold:true,face:"Arial"});
  else {
    text("SecondHeadline",22,549,956,148,"Islanders await the first supplies in eleven days",65,headline);
    text("Feature",36,715,928,196,"The harbour master has cleared two berths for the incoming ships. On the waterfront, lorry drivers spent the night in their cabs to be first in line when the gates opened. The hospital has asked that the medical stores be unloaded first.",32,{leading:41});
    text("Byline",37,923,928,37,"FROM OUR SPECIAL CORRESPONDENT     •     THE WATERFRONT",17,{face:"Arial",bold:true});
  }
  rule(23,977,954,5);rule(498,1000,2,320);
  text("LeftHeadline",28,997,450,95,"Dockers return to work",39,headline);
  text("LeftStory",34,1103,438,214,"All three shifts reported for duty yesterday. A second crane has been brought over from the naval yard to clear the backlog of cargo.",26,{leading:32});
  text("RightHeadline",518,997,450,95,"A break in the weather",39,headline);
  text("RightStory",524,1103,438,214,"The weather service expects lighter winds by midday. A bank of fog still covers the outer islands, where visibility is less than a mile.",26,{leading:32});
  rule(23,1342,954,2);
  text("Footer",26,1350,948,37,"SHIPPING  4      •      WORLD  6      •      FINANCE  11      •      SPORT  24",18,{...headline,face:"Arial"});
}
