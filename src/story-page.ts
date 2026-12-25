import type {TemplateChoice} from "./event-templates";
import {sampleStory} from "./story-copy";
import {sheet,center,right,serif,typewriter,mono} from "./story-layout";
import {pressPage} from "./story-press";
import {reportPage} from "./story-report";

export function storyPage(choice:TemplateChoice,name:string,description="") {
  const s=sheet(choice);
  const {source,date,paper,rule,frame,text,stock,picture,photo}=s;
  const id=source.variant,sample=sampleStory(id);
  const title=name.trim()||sample.name,lead=description.trim().replaceAll("\\n","\n")||sample.description;
  const mid={...center,bold:true};
  switch(id) {
    case "broadsheet":case "tabloid":case "gazette":case "weekly":case "cover":case "broadcast":
      pressPage(s,title,lead);break;
    case "signal":case "wire":case "flash":case "intercept":case "field":case "intel":
    case "orders":case "guidance":case "logistics":case "sitrep":
      reportPage(s,title,lead);break;
    case "intro":case "ending": {
      const end=id==="ending";
      paper(1560,920,"#22292E","#D8DCE0","Roboto");
      text("Heading",150,8,1260,43,end?"EPILOGUE":"INTRODUCTION",28,mid);
      text("Theatre",150,52,1260,25,"SOUTH ATLANTIC     •     "+date.toUpperCase(),13,{...center,color:"#99A1A8"});
      frame(1460,21,76,38,"#3E454B");
      text("PageNumber",1460,21,76,38,"1 / 1",15,center);
      rule(22,86,1516,1,"#3E454B");
      rule(486,116,588,365,"#94A7B9");
      if(!photo(486,116,588,365,"moon_falklands_map"))
        text("TheatreTitle",490,120,580,357,"SOUTH ATLANTIC\n1982",50,{...mid,color:"#25313A"});
      text("Caption",206,488,1148,28,"South Atlantic, "+date,13,{...center,italic:true,color:"#AEB7BD"});
      text("SlideTitle",185,539,1190,63,title,27,mid);
      text("SlideBody",185,609,1190,93,lead,19,{leading:29});
      text("SlideDetail",185,714,1190,140,end?
        "At the customs shed, a line of lorries stretched all the way back to the town. They would be there until midnight. Beyond the breakwater the escorts turned east, bound for their home port.":
        "The passage from the mainland takes two nights in good weather. Since the pilots stopped sailing after dark, ships have had to wait offshore for daylight. This morning the harbour master received word that an escort group was on its way.",19,{leading:29});
      break;
    }
    case "map": {
      // The vanilla map uses a full-bleed chart with translucent yellow labels.
      paper(1360,1030,"#93A8BB","#101411");
      const chart=photo(0,0,1360,1030,"AtlanticFar");
      rule(46,40,846,110,"#EBEEE8AA");
      text("Title",67,55,804,80,title,39,{bold:true});
      if(chart) {
        rule(362,363,236,53,"#BAEEE8AA");rule(817,459,235,53,"#BAEEE8AA");
        text("Station",370,370,220,39,"Ocean weather ship",20,center);
        text("Passage",825,465,219,39,"Western approaches",20,center);
      } else {
        text("Forecast",80,264,1200,414,"NORTH ATLANTIC\nWesterly winds, force six to seven.\nPoor visibility near the coast.",45,{...center,leading:87});
      }
      rule(46,822,1268,163,"#EDEEE8AA");
      text("Body",72,835,1216,135,lead,29,{leading:39});
      break;
    }
    case "chapter": {
      paper(1000,910,"#2B2D31","#C3C9D0","Roboto");
      text("Heading",30,11,940,64,"INTRODUCTION",36,mid);
      rule(25,82,950,1,"#949AA1");
      if(!photo(32,99,936,483,"00_campaign_background")) {
        frame(35,104,930,467,"#949AA1");
        text("Reference",60,138,880,100,"SHIPPING FORECAST",33,mid);
        text("Forecast",110,248,780,245,"WESTERN APPROACHES         W  5–6\nCENTRAL ATLANTIC           SW 6–7\nEASTERN APPROACHES         W  4–5",25,{face:mono,...center,leading:58});
      }
      text("Title",41,605,918,61,title,27,{bold:true});
      text("Body",41,679,918,98,lead,20,{leading:29});
      text("Detail",41,790,918,90,"The merchantmen are already under way. Their masters expect to meet the escorts before sunrise, just beyond the range of the harbour lights.",20,{leading:29});
      break;
    }
    case "notice":case "communique": {
      const formal=id==="communique";
      paper(860,formal?1110:448,formal?"#EEECD8":"#EFEDDF","#24241E",typewriter);
      text("Date",60,36,740,46,date.toUpperCase(),19,{...center,color:"#736E59"});
      text("Title",60,98,740,90,title,formal?24:30,mid);
      text("Body",70,206,720,204,lead,formal?22:25,{leading:37});
      if(formal) {
        text("Statement",70,432,720,288,"The port captain has placed both tugs at the disposal of the civilian authorities. The hospital will receive its consignment of medicines before the end of the day.",22,{leading:37});
        text("Conclusion",70,733,720,159,"The next communiqué will be issued when the remaining ships are alongside.",22,{leading:37});
        text("Issuer",70,948,720,70,"PRESS SECRETARIAT",20,right);
      }
      break;
    }
    case "commander":case "complete":case "choice": {
      const officer=id==="commander",decision=id==="choice";
      paper(900,officer?455:355,"#2B2D31","#F3F4F5","Roboto");
      text("Title",36,26,828,65,title,27,{bold:true});
      rule(36,99,828,1,"#949AA1");
      text("Body",36,114,828,108,lead,19,{leading:28});
      if(officer) {
        text("Appointment",36,243,820,44,"Commander, First Escort Group",21);
        frame(36,301,828,81,"#949AA1");
        text("Assignment",54,302,792,78,"Flagship     /     Cruiser Aurora",20);
      } else text("Closing",36,240,828,85,decision?"Choose the inner passage or the outer roadstead on the campaign map.":"Your ships are due home on Friday. Good luck, Commander.",19,{leading:27});
      break;
    }
    case "citation":case "surrender": {
      const award=id==="citation";
      paper(1080,1455,award?"#FAEBD7":"#F9F7F1","#171714",award?serif:mono);
      if(award) {
        frame(41,42,998,1370,"#3B4553",3);frame(51,52,978,1350,"#3B4553");
        picture("Seal",stock("Seal_of_the_United_States_Department_of_the_Navy"),93,86,135,135);
        picture("Decoration",stock("Navy_Cross"),879,84,91,201);
      }
      text("Authority",223,97,634,99,award?"DEPARTMENT OF THE NAVY":"HEADQUARTERS",42,mid);
      text("Heading",85,282,910,115,award?"NAVY CROSS":"ARTICLES OF AGREEMENT",56,mid);
      text("Subject",80,452,920,95,title,39,mid);
      text("Body",103,611,874,220,lead,29,{leading:42});
      text("Details",103,855,874,237,award?"Despite the danger to his own vessel, he remained alongside until the last survivor had been taken aboard. His conduct reflected great credit upon himself and the naval service.":"All personnel will remain in their present positions until further orders. The care of the sick and wounded will continue without interruption.",27,{leading:41});
      text("Date",105,1191,382,84,date,23);
      text("Signature",506,1150,466,116,award?"James Whitmore":"A. J. Morgan",54,{...center,face:"Brush Script MT",italic:true});
      rule(510,1273,454,1);
      text("Office",504,1282,465,73,award?"Secretary of the Navy":"Officer commanding",22,center);
      break;
    }
    case "record": {
      if(source.campaign!=="pacific") {
        const argentina=source.campaign==="argentina";
        const accent=argentina?"#B5232C":"#10151D",ink="#202528";
        paper(1050,1004,"#D0C7B4",ink);
        rule(0,0,340,1004,argentina?"#252D30":"#10151D");
        rule(0,0,340,174,accent);
        text("Masthead",16,17,308,104,argentina?"GENTE":"THE FLEET",93,{...mid,face:"Impact",color:"#FFF6DE"});
        text("Edition",15,115,310,35,"SPECIAL EDITION",15,{...mid,color:"#FFF6DE"});
        text("BookTitle",21,215,292,253,"SHIPS\n& SQUADRONS",47,{bold:true,face:"Impact",color:"#FFF6DE"});
        text("Subtitle",24,470,284,62,"A RECORD OF SERVICE",18,{color:"#D6D3C7"});
        rule(0,595,340,409,"#F3EEDF");
        picture("Theatre",stock("moon_falklands_map"),11,626,318,241);
        text("TheatreName",30,887,280,68,"SOUTH ATLANTIC    1982",18,mid);
        text("Date",384,43,617,40,date,18,right);
        text("Title",384,98,617,97,title,47,{face:serif,bold:true});
        text("Summary",384,204,617,106,lead,21,{leading:29});
        const rows=[
          ["SHIPS & SUBMARINES","Escort Division 3","Two frigates","Veteran","4 patrols"],
          ["AIRCRAFT SQUADRONS","Maritime Flight 2","Four helicopters","Regular","7 sorties"]
        ];
        rows.forEach(([category,name,type,experience,honours],i)=>{
          const y=341+i*292,k="Entry"+(i+1);
          text(k+"Category",384,y,617,38,category,16,{bold:true});
          rule(384,y+43,617,212,"#F3EEDF");
          text(k+"Name",405,y+57,574,55,name,31,{face:serif,bold:true});
          text(k+"Type",405,y+115,574,36,type,19);
          rule(405,y+161,574,1,"#B5A58A");
          text(k+"Skill",405,y+169,270,74,"EXPERIENCE\n"+experience,17,{leading:27});
          text(k+"Honours",702,y+169,265,74,"BATTLE HONOURS\n"+honours,17,{leading:27});
        });
        text("Folio",384,933,617,35,"1 / 1",16,right);
        break;
      }
      paper(1160,840,"#242A30","#D8DCE0","Roboto");
      rule(0,0,1160,166,"#F2F0E6");
      if(!picture("Header",stock("tg773_scoreboard_header"),74,18,1012,130))
        text("Header",74,18,1012,130,"SCOREBOARD",62,{...mid,color:"#171717"});
      text("Title",50,201,1060,78,title,38,mid);
      text("Date",50,293,1060,44,date.toUpperCase(),24,center);
      rule(88,378,984,247,"#F2F0E6");
      const icons=picture("Scoreboard",stock("tg773_scoreboard_results"),135,400,890,125);
      ["Islands","Ships","Submarines","Aircraft"].forEach((key,i)=>{
        if(!icons)text(key+"Label",128+i*226,417,226,78,key,23,{...mid,color:"#171717"});
        text(key,128+i*226,526,226,75,["1","0","0","2"][i],42,{...mid,color:"#171717",face:mono});
      });
      text("Summary",118,674,924,110,lead,23,center);
      break;
    }
    default:throw Error("Unsupported story layout.");
  }
  return s.xml();
}
