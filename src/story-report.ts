import {center,right,mono,serif,typewriter,type Sheet} from "./story-layout";

const reports:Record<string,[string,string,string,string,string]>={
  sitrep:["CONFIDENTIAL","Foreign and Commonwealth Office","Port facilities","Two tugs are available for harbour duties. The outer pier remains closed pending an inspection by the port engineer.","The next report will include the latest position on medical supplies and the sailing programme."],
  intel:["SECRET","United States Department of State","Washington, D.C.  20520","The port captain believes the remaining vessels can be unloaded within forty-eight hours. The labour office has agreed to provide a night shift.","We expect an announcement from the ministry once the pilots have confirmed that the channel is clear."],
  orders:["TOP SECRET","HIGH COMMAND OF THE NAVY","Copy No. 1","The harbour master will place two pilots at your disposal. Merchant captains have received the revised sailing order by hand.","Report arrival to Fleet Headquarters. The naval liaison officer will meet you on the main quay."],
  logistics:["SECRET","EXCLUSIVE","Time zone used throughout this message is ZULU.","A.   FUEL OIL.  Sufficient for all units. The auxiliary will remain with the group until transfers are complete.","B.   STORES.  Collect mail and medical supplies at the same time. Advise the supply officer of any outstanding requirements."],
  guidance:["UNCLASSIFIED","FOREIGN OFFICE","BY TELEGRAPH","A.   Spokesmen may refer to the statement issued by the port authority. No further details of the voyage are available for release.","B.   Questions about the distribution of stores should be referred to the civil administration on the island."],
  intercept:["TOP SECRET","MEMORANDUM FOR THE DIRECTOR","Office of Naval Intelligence","The operator asked for a pilot and two tugs. A second station confirmed that the leading ship would carry a small party of medical staff.","The last part of the transmission was lost in interference. The call signs agree with those recorded earlier this week."]
};

export function reportPage(s:Sheet,title:string,lead:string) {
  const {source,date,paper,rule,frame,text,photo}=s,id=source.variant;
  const mid={...center,bold:true},ink="#24241E",cream="#EEECD8";
  if(id==="signal"||id==="wire") {
    const wire=id==="wire";
    paper(860,1080,wire?"#F8F2D8":cream,wire?"#353124":ink,typewriter);
    if(wire) {
      frame(72,45,78,74,"#455F42",4);
      text("Copy",72,45,78,74,"3",42,{...mid,color:"#455F42"});
      text("Stamp",526,55,249,57,date.toUpperCase(),24,right);
    } else text("Classification",73,45,714,50,"SECRET",22,center);
    text("SignalNumber",76,142,716,41,wire?"AGENCY 172   -   MARITIME DESK":'MESSAGE "INFORMATION" No. 052',23);
    text("DateTime",76,190,716,35,"0615Z  "+date.toUpperCase(),20);
    if(!wire) {
      text("Routing",76,259,722,120,"FM    COMMANDER ESCORT GROUP\nTO    COMMANDER NAVAL OPERATIONS\nINFO  PORT CONTROL",21,{leading:36});
    }
    const y=wire?261:410;
    text("Subject",76,y,718,79,title,24,{bold:true});
    text("Body",76,y+89,718,159,wire?lead:"1.  "+lead,21,{leading:30});
    text("Details",76,y+257,718,135,wire?
      "A tug sounded its whistle as the ship passed the breakwater. On shore, several hundred people were waiting for the first sight of relatives returning after six weeks at sea.":
      "2.  Pilot embarked in lead vessel at 0540Z. Discharge of priority stores commenced at first light.",20,{leading:30});
    text("FollowUp",76,y+400,718,122,wire?
      "The port captain said a second vessel was expected alongside by noon. The weather office has lifted its gale warning.":
      "3.  The group will remain in harbour pending further instructions.",20,{leading:30});
    text("End",76,1000,711,37,wire?"1355    END OF DISPATCH":"BT                                      NNNN",19);
    return;
  }
  if(id==="field"||id==="flash") {
    const field=id==="field";
    paper(1140,field?1370:1000,"#EFEDDF","#28271F",serif);
    text("Office",60,53,1020,36,"ARMY GENERAL STAFF",21,mid);
    text("Branch",60,94,1020,33,"OPERATIONS BRANCH",21,mid);
    const bottom=field?1275:904;
    frame(57,165,1026,bottom-165,ink,2);
    rule(291,165,2,bottom-165);rule(57,228,1026,2);
    text("DateHeading",65,170,215,53,"DATE / TIME",20,mid);
    text("Heading",310,170,750,53,"EVENTS",20,mid);
    text("Stamp",66,256,218,77,date.toUpperCase()+"\n0715",21,{...center,leading:32});
    text("Subject",322,253,728,72,title,29,{bold:true});
    text("Body",322,332,728,130,lead,24,{leading:33});
    text("Details",322,476,728,166,field?
      "The harbour engineer reports that the inner face of the pier is sound. Cargo can be landed by the ship’s own derricks while the crane is being repaired.":
      "At 0810 the fog lifted briefly. The pilot launch was seen alongside the first vessel. The officer of the watch counted eight merchant ships and two escorts.",24,{leading:33});
    if(field) {
      frame(317,666,733,384,"#776E5D");
      if(!photo(328,676,711,364)) {
        text("Annex",345,683,680,58,"ANNEX A     •     DAMAGE RETURN",22,mid);
        rule(345,750,673,1);
        text("Return",356,760,657,265,"East pier, outer crane      OUT OF SERVICE\nEast pier, inner berth      AVAILABLE\nWest pier, both berths      OCCUPIED\nHarbour tug                 AVAILABLE",19,{face:mono,leading:49});
      }
    }
    text("FollowUp",322,bottom-175,725,137,field?"A further inspection is to be made at low water. Until then all loads are to be taken across the inner berth.":"Port Control has confirmed the arrival of the convoy. A complete manifest is expected by midday.",24,{leading:33});
    text("Folio",62,bottom+17,1010,40,"Page 1 – 1",18,right);
    return;
  }
  const [mark,office,department,details,action]=reports[id];
  const guidance=id==="guidance",orders=id==="orders",log=id==="logistics",intel=id==="intel";
  const face=guidance||id==="sitrep"?typewriter:mono;
  paper(900,1140,guidance?"#E3A9BC":log?"#F1EBD9":"#FAF9F5",guidance?"#35302F":"#202122",face);
  if(guidance) {
    rule(47,0,3,1140,"#537E69");rule(853,0,3,1140,"#537E69");
    rule(47,265,809,2,"#537E69");rule(47,939,809,2,"#537E69");
  }
  text("Classification",78,41,744,50,mark,log?36:21,mid);
  text("Serial",78,106,317,34,orders?"No. 374/PR/52":"S/S  8528428",17);
  text("Date",474,106,348,34,date,19,right);
  text("Office",73,150,754,61,office,log?36:25,{...mid,face:intel?serif:face});
  text("Department",78,213,744,38,department,18,center);
  text("Recipient",78,275,744,56,orders?"TO      COMMANDER, ESCORT GROUP":intel?"MEMORANDUM FOR THE WHITE HOUSE":guidance?"TO ALL ADDRESSEES":"DISTRIBUTION     FLEET STAFF",20);
  text("Subject",78,346,744,89,title,25,{bold:true});
  const para={leading:29};
  text("Summary",78,451,744,133,lead,20,para);
  text("Assessment",78,593,744,142,details,20,para);
  text("Action",78,752,744,150,action,20,para);
  text("Signature",81,962,738,46,orders?"CHIEF OF STAFF":guidance?"PRESS OFFICE":"Duty Officer",20,right);
  text("Footer",75,1042,750,63,mark,log?36:19,mid);
}
