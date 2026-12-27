const campaigns={
  argentina:"south-atlantic-1982-argentina",uk:"south-atlantic-1982-uk",
  pacific:"pacific-strike-task-force",molniya:"strike-group-molniya-1985",linear:"linear-campaign-proto-1"
};
export type Campaign=keyof typeof campaigns;
type Examples=Partial<Record<Campaign,string[]>>;
const series=(prefix:string,count:number,suffix="")=>Array.from({length:count},(_,i)=>prefix+i+suffix);

// A layout appears once in the picker. Variants change the wording, palette and
// credit without introducing another template for each issue or translation.
function examples(variant:string,label:string,files:Examples) {
  return Object.entries(files).flatMap(([key,names])=>names.map(file=>({
    variant,label,campaign:key as Campaign,file,path:"campaigns/"+campaigns[key]+"/art/"+file+".xml"
  })));
}
function layout(id:string,title:string,group:string,photo:boolean,...variants:ReturnType<typeof examples>[]) {
  return {id,title,group,photo,sources:variants.flat()};
}
const press="Press and broadcast",dispatch="Messages and reports",story="Briefings and story",end="Records and endings";
export const templates=[
  layout("slides","Opening and closing slides",story,true,
    examples("intro","Opening slide",{
      argentina:["AR00_intro_en",...series("AR00_",5,"_en")],uk:series("sa1982_uk_opening_",8,"_en")
    }),
    examples("ending","Epilogue slide",{
      argentina:[...series("END_D_",3,"_en"),...series("END_N_",3,"_en"),...series("END_V_",3,"_en"),"END_V_newspaper_en"],
      uk:series("END_V_",2,"_en")
    })),
  layout("chapter","Illustrated chapter",story,true,
    examples("chapter","Illustrated chapter",{pacific:series("s01_window_",8).slice(1)})),
  layout("map","Map briefing",story,true,
    examples("map","Map briefing",{linear:["free_event_8"]})),
  layout("notice","Notice or communiqué",story,false,
    examples("notice","Campaign notice",{argentina:["19820515_pebble_raid_notice_en"]}),
    examples("communique","Official communiqué",{argentina:["19820426_comunicado_event"]}),
    examples("complete","Campaign conclusion",{linear:["complete_event_14"],pacific:["event_pacific_strike_outro"]})),
  layout("decision","Decision point",story,false,
    examples("choice","Decision point",{linear:["complete_event_10"]})),
  layout("commander","Commander profile",story,false,
    examples("commander","Commander profile",{molniya:["00_commander_name"]})),
  layout("newspaper","Newspaper",press,true,
    examples("broadsheet","Broadsheet",{
      argentina:["19820404_clarin_en","19820502_newspaper_event","19820520_newspaper_event","END_D_newspaper_en","END_N_newspaper_en"],
      pacific:["19850626_newspaper_event"],linear:["free_event_1","free_event_2","free_event_5","free_event_14"],
      molniya:["01_newspaper_event","12_outro_event"]
    }),
    examples("tabloid","Tabloid",{
      uk:["19820403_moon_its_war","19820403_newspaper_event","19820503_newspaper_event","19820613_newspaper_event"],
      argentina:["19820504_newspaper_belgrano_event"]
    }),
    examples("gazette","State gazette",{linear:["free_event_7","free_event_17"]})),
  layout("magazine","Magazine and weekly cover",press,true,
    examples("cover","Magazine cover",{argentina:["19820506_magazine_event","19820503_extra_carrier_event","END_V_gente_carriers_en","END_V_gente_en"]}),
    examples("weekly","Illustrated weekly",{molniya:["18_weekly_event"],uk:["19820426_headline_empire","19820426_newspaper_event"]})),
  layout("broadcast","Breaking news",press,true,
    examples("broadcast","Breaking news",{pacific:["19850626_breakingnews_event","19850708_breakingnews_event","19850812_breakingnews_event","19850930_breakingnews_event","19851012_breakingnews_event"]})),
  layout("message","Signal, cable or intercept",dispatch,false,
    examples("signal","Naval signal",{
      argentina:["19820503_belgrano_signal_event"],uk:["19820425_rejoice_event","19820502_intel_event","19820506_intel_event"],
      pacific:["19850701_intel_event","19850808_intel_event","19850819_coastwatcher_report","19850921_17mau_targeting_intel"]
    }),
    examples("flash","Flash message",{argentina:["19820521_flash_event"],uk:["19820524_press_on_event","19820527_vigour_event"]}),
    examples("wire","News agency cable",{argentina:["19820512_cable_event"]}),
    examples("intercept","Intercept transcript",{molniya:["04_interstitial_event","10_interstitial_event"],linear:["free_event_10"],pacific:["19850821_senyavin_intercept","19850921_china_intercept_sandakan"]})),
  layout("report","Report or memorandum",dispatch,false,
    examples("sitrep","Situation report",{uk:["19820502_fco_sitrep_event"],pacific:["19850709_jcs_sitrep_palawan","19850808_sitrep"]}),
    examples("intel","Intelligence summary",{pacific:["19850828_intsum_event"],linear:["free_event_3"],uk:["19820529_umbra_event"]}),
    examples("logistics","Logistics advisory",{uk:["19820525_logistics_advisory","19820605_forward_base_report"],pacific:["19850719_logistics_advisory"]}),
    examples("orders","Command orders",{molniya:["02_intro_event","06_interstitial_event","08_interstitial_event"]}),
    examples("guidance","Press guidance",{uk:["19820504_belgrano_guidance_event"]})),
  layout("field","Illustrated field report",dispatch,true,
    examples("field","Field report with photograph",{argentina:["19820516_intel_event","ar06_stanley_skyhawks_event_en"],pacific:["19851001_palawan_bda_report"]})),
  layout("certificate","Formal document",end,false,
    examples("citation","Award citation",{linear:["free_event_12"]}),
    examples("surrender","Instrument of surrender",{uk:["19820614_surrender_event"]})),
  layout("record","Combat record",end,false,
    examples("record","Combat record",{pacific:["event_task_force_77_combat_record"],molniya:["combat_record"],argentina:["final_results_0_en"],uk:["final_results_en"]}))
];

export interface TemplateChoice {id:string;source:string;image?:string;stock?:boolean;parent?:number}
export type Inspiration=typeof templates[number]["sources"][number];

// Sea Power resolves bindings through one AssetsPath per language. Keep custom
// images local, and only reference reusable stationery from the installed game.
function art(folder:Campaign,...keys:string[]) {
  const dir="campaigns/"+campaigns[folder]+"/art";
  return {dir,keys,paths:keys.map(key=>dir+"/"+key+".png")};
}
export function stationery(s:Inspiration) {
  switch(s.variant) {
    case "intro":case "ending":return art("uk","moon_falklands_map");
    case "weekly":case "cover":return art("uk","moon_falklands_map","moon_paper_wear");
    case "chapter":return art("linear","00_campaign_background");
    case "map": {
      const dir="campaigns/"+campaigns.linear+"/missions/03 Mind the Gap_briefing";
      return {dir,keys:["AtlanticFar"],paths:[dir+"/AtlanticFar.png"]};
    }
    case "broadsheet":
      if(s.file==="END_N_newspaper_en")return art("argentina","harwich_times_masthead","umbra_print_grain");
      return s.campaign==="argentina"?art("argentina","umbra_print_grain"):
      art("linear",s.campaign==="linear"?"washington_times_herald_logo":"world_news_logo");
    case "gazette":return art("linear","07_ru_newspaper_header");
    case "tabloid":return art("uk","moon_paper_wear","moon_falklands_map");
    case "broadcast":return art("linear","world_news_logo","00_campaign_background");
    case "wire":case "flash":case "field":return art("argentina","moon_paper_wear");
    case "guidance":return art("uk","umbra_print_grain");
    case "citation":return art("linear","Navy_Cross","Seal_of_the_United_States_Department_of_the_Navy");
    case "record":return s.campaign==="pacific"?art("pacific","tg773_scoreboard_header","tg773_scoreboard_results"):
      art("uk","moon_falklands_map");
    case "intercept":case "orders":case "intel":case "sitrep":return art("pacific","bkg_paper");
  }
}
export const stationeryPaths=[...new Set(templates.flatMap(t=>t.sources.flatMap(s=>stationery(s)?.paths??[])))];
export function inspiration(choice:TemplateChoice) {
  const template=templates.find(t=>t.id===choice.id);
  const source=template?.sources.find(s=>s.path===choice.source);
  if(!source)throw Error("Choose a story template and a matching vanilla reference.");
  return source;
}
export function storyArt(choice:TemplateChoice) {
  return choice.stock&&!choice.image?.trim()?stationery(inspiration(choice)):undefined;
}
