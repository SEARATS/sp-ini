import {encodeXml} from "./event-xml";
import {templates,type Campaign,type TemplateChoice} from "./event-templates";

const palettes:Record<Campaign,[string,string]>={
  argentina:["#235676","South Atlantic"],uk:["#88312F","South Atlantic"],
  pacific:["#235B62","Pacific"],molniya:["#962F26","Fleet"],linear:["#273B55","World"]
};

// Only static controls are emitted. Slides, scorecards and decisions are
// starting layouts. Campaign-specific actions and bindings belong to the author.
export function storyPage(choice:TemplateChoice,name:string,description="") {
  const template=templates.find(t=>t.id===choice.id);
  const reference=template?.sources.find(s=>s.path===choice.source);
  if (!reference) throw Error("Choose a story template and a matching vanilla reference.");
  const image=choice.image?.trim();
  if (image && (!template.photo || !/^[\p{L}\p{N}_ .-]+$/u.test(image) || image.includes("..")))
    throw Error("Use an image name without a folder or binding expression.");
  const [accent,region]=palettes[reference.campaign],id=reference.variant;
  const stamp=/^(\d{4})(\d{2})(\d{2})_/.exec(reference.file);
  const date=stamp ? stamp.slice(1).join("-") : "[DATE]";
  const title=name.trim() || reference.label;
  const summary=description.trim() || "Describe what happened and how it affects the next mission.";
  const ink="#1F272B",paper="#F6F3EA",navy="#162532",white="#F5F7F9",muted="#A8C4CD";
  const serif="Times New Roman",mono="Courier New";
  let width=900,height=1120,background=paper,font="Arial",foreground=ink,padding=52;
  const parts:string[]=[];
  function text(key:string,value:string,size:number,opts:{color?:string;bold?:boolean;center?:boolean;gap?:number;face?:string}={}) {
    // A leading brace starts a markup extension in XAML.
    const literal=value.startsWith("{") ? "{}"+value : value;
    return '<TextBlock x:Name="'+key+'" Text="'+encodeXml(literal)+'" FontSize="'+size+'" TextWrapping="Wrap"'+
      (opts.face ? ' FontFamily="'+opts.face+'"' : "")+(opts.color ? ' Foreground="'+opts.color+'"' : "")+
      (opts.bold ? ' FontWeight="Bold"' : "")+(opts.center ? ' TextAlignment="Center"' : "")+
      ' Margin="0,0,0,'+(opts.gap ?? 18)+'"/>';
  }
  function band(key:string,value:string,bg=accent,size=21) {
    return '<Border Background="'+bg+'" Padding="14,10" Margin="0,0,0,20">'+
      text(key,value,size,{bold:true,color:white,center:true,gap:0})+'</Border>';
  }
  function rule(color=accent) {
    return '<Border Height="3" Background="'+color+'" Margin="0,0,0,20"/>';
  }
  function photo(h:number,caption="Photograph") {
    const media=image ? '<Image x:Name="Illustration" Source="{Binding Assets['+encodeXml(image)+']}" Stretch="UniformToFill"/>' :
      '<TextBlock x:Name="ImagePlaceholder" Text="'+caption+'" Foreground="#E2EAF0" FontSize="24" HorizontalAlignment="Center" VerticalAlignment="Center"/>';
    return '<Border Background="'+accent+'" Height="'+h+'" ClipToBounds="True" Margin="0,0,0,18">'+media+'</Border>';
  }
  function columns(left:string,right:string) {
    return '<Grid><Grid.ColumnDefinitions><ColumnDefinition Width="*"/><ColumnDefinition Width="24"/><ColumnDefinition Width="*"/></Grid.ColumnDefinitions>'+
      '<StackPanel>'+left+'</StackPanel><StackPanel Grid.Column="2">'+right+'</StackPanel></Grid>';
  }
  const centered={bold:true,center:true};
  const field=(key:string,heading:string,body:string)=>text(key+"Title",heading,23,{bold:true,color:accent,gap:6})+text(key,body,21,{gap:32});
  switch (id) {
    case "map":
      width=1400;height=900;background=navy;foreground=white;
      parts.push(text("Title",title,42,{bold:true}),rule(muted),photo(465,"Chart"),
        columns(text("Area",region.toUpperCase()+"   /   [GRID REFERENCE]",21,{color:muted,bold:true})+
          text("Legend","A   [Position]       B   [Position]",20),text("Briefing",summary,23)));
      break;
    case "intro": case "ending": case "chapter": {
      width=1440;height=900;background=navy;foreground=white;
      const chapter=id==="chapter";
      const slide=Number(/_(\d+)(?:_en)?$/.exec(reference.file)?.[1] ?? 0);
      const label=id==="ending" ? "EPILOGUE   /   "+(slide+1) :
        chapter ? "CHAPTER "+(slide+1) : "INTRODUCTION   /   "+(reference.file==="AR00_intro_en" ? 1 : slide+(reference.campaign==="argentina" ? 2 : 1));
      parts.push(text("Section",label,19,{color:muted,bold:true,center:!chapter}),rule(muted));
      if (chapter) parts.push(columns(photo(560),text("Title",title,48,{bold:true})+text("Body",summary,26)));
      else parts.push(text("Title",title,44,centered),photo(396),
        text("Caption",region.toUpperCase()+"   /   "+date,17,{center:true,color:muted}),text("Body",summary,25,{center:true}));
      break;
    }
    case "broadsheet": case "tabloid": case "gazette": {
      width=1000;height=1410;font=serif;
      const tabloid=id==="tabloid",gazette=id==="gazette";
      const masthead=region+(gazette ? " Gazette" : tabloid ? " Express" : " Register");
      parts.push(text("Edition","[CITY]     /     "+date+"     /     MORNING EDITION",17,{center:true,face:"Arial"}),
        tabloid ? band("Masthead",masthead.toUpperCase(),"#B12926",68) : text("Masthead",masthead,78,{...centered,color:gazette ? accent : ink}),
        rule(ink),text("Headline",title,64,{...centered,face:tabloid ? "Arial Black" : serif}),
        text("Deck",summary,28,{center:true}),photo(tabloid ? 555 : 500),
        text("Caption","[Location]   /   [Photo credit]",17,{face:"Arial"}),rule(ink),
        columns(field("Lead","Latest developments","Write the lead story here."),field("Analysis","Background","Add context and reactions here.")),
        rule(ink),text("Footer","IN THIS ISSUE     /     [More headlines and page numbers]",18,{face:"Arial",center:true}));
      break;
    }
    case "weekly": case "cover": {
      background=navy;foreground=white;
      parts.push(text("Edition","SPECIAL EDITION     /     "+date,17,{color:muted}),
        text("Masthead",region+(id==="weekly" ? " Weekly" : " Review"),70,{bold:true,face:id==="weekly" ? serif : "Arial Black"}),
        photo(500),text("Headline",title,48,{bold:true}),text("Deck",summary,25));
      break;
    }
    case "broadcast":
      width=1280;height=800;background=navy;foreground=white;padding=32;
      parts.push(photo(410,"News footage"),band("Banner","BREAKING NEWS","#A12A28",26),text("Headline",title,44,{bold:true}),text("Ticker",summary,25));
      break;
    case "commander":
      width=900;height=636;
      parts.push(text("Heading","PERSONNEL RECORD",20,{color:accent,bold:true}),rule(),
        text("Officer",title,48,{bold:true,face:serif}),columns(field("Rank","Rank","[Rank]"),field("Fleet","Assignment","[Command]")),
        text("Profile",summary,23,{gap:44}),rule(),text("Signature","[Reporting officer]",20,{face:serif}));
      break;
    case "notice": case "communique": case "choice": case "complete":
      width=960;height=650;
      parts.push(band("Banner",({notice:"NOTICE",communique:"OFFICIAL COMMUNIQUÉ",choice:"DECISION",complete:"CAMPAIGN COMPLETE"})[id]),
        text("Title",title,46,{...centered,face:serif}),text("Body",summary,26,{center:true}),rule());
      if (id==="choice") parts.push(columns(field("OptionA","Option A","Describe the first route."),field("OptionB","Option B","Describe the alternative.")));
      else parts.push(text("Issued","[Location]   /   [Date]",20,{center:true,color:accent}));
      break;
    case "citation": case "surrender":
      font=serif;padding=84;
      parts.push(rule(),text("Authority","[ISSUING AUTHORITY]",24,centered),
        text("Heading",id==="citation" ? "Citation" : "Instrument of Surrender",50,{...centered,color:accent,gap:52}),
        text("Subject",title,38,centered),text("Body",summary,27,{gap:74}),rule(),
        columns(text("Signature","[Name and rank]",22),text("Date","[Place and date]",22)));
      break;
    case "record":
      width=1160;height=800;
      parts.push(band("Banner","CAMPAIGN RECORD"),text("Heading",title,40,{bold:true}),text("Summary",summary,22),rule(),
        columns(field("Force","Task force","[Formation]"),field("Command","Commander","[Officer]")),
        columns(field("Missions","Missions completed","[Count]"),field("Result","Result","[Outcome]")),
        field("Remarks","Remarks","[Add campaign statistics or bindings here.]"));
      break;
    case "signal": case "flash": case "wire": case "intercept": {
      font=mono;
      const wire=id==="wire";
      parts.push(band("Header",wire ? "NEWS WIRE" : id==="flash" ? "FLASH" : id==="intercept" ? "INTERCEPT LOG" : "NAVAL MESSAGE"),
        text("Stamp",date+"   [TIME]     [SERIAL]",21,{bold:true}),rule(),
        text("Routing",wire ? "ORIGIN   [CITY]\nDESK     [AGENCY]" : "FM    [ORIGIN]\nTO    [ADDRESSEE]\nINFO  [DISTRIBUTION]",22),
        text("Subject",title,30,{bold:true,gap:38}),text("Message",summary,23,{gap:60}),rule(),
        text("End",wire ? "END OF DISPATCH" : "NNNN",20,{bold:true}));
      break;
    }
    default: {
      const sections:Record<string,string[]>={
        sitrep:["Situation","Assessment","Next report"],intel:["Summary","Sources","Confidence"],
        logistics:["Availability","Restrictions","Resupply"],guidance:["Statement","Talking points","Enquiries"],
        orders:["Task","Execution","Reporting"],field:["Observations","Assessment","Follow-up"]
      };
      const [first,second,third]=sections[id];
      font=id==="orders" ? serif : "Arial";
      parts.push(text("Office","[ISSUING OFFICE]     /     "+date,18,{bold:true,color:accent}),rule(),
        text("Category",reference.label.toUpperCase(),20,{bold:true}),text("Subject",title,38,{bold:true,gap:38}),
        field("Summary",first,summary));
      if (id==="field") parts.push(photo(280));
      parts.push(field("Details",second,"[Add details here.]"),field("Action",third,"[Add instructions here.]"));
    }
  }
  return ['<!-- SP.ini starter inspired by Sea Power: '+reference.path+' -->',
    '<Viewbox xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Stretch="Uniform">',
    '  <Border Width="'+width+'" Height="'+height+'" Padding="'+padding+'" Background="'+background+'" TextElement.FontFamily="'+font+'" TextElement.Foreground="'+foreground+'">',
    '    <StackPanel>',...parts.map(part=>"      "+part),'    </StackPanel>','  </Border>','</Viewbox>',""].join("\n");
}
