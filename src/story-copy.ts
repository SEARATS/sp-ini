// Fictional, editable copy. Each family starts with a complete page even in
// a new campaign without a local art folder.
const stories:Record<string,[string,string]>={
  intro:["The island lifeline","Every Friday the islanders gather at the head of the quay. The mail steamer brings fresh food, medicine and letters from the mainland. This week the berth has stood empty for three days."],
  ending:["The first ship home","At dawn the harbour pilot climbed the ladder of the first merchant ship to return. The men on the breakwater recognised her by the blue star painted on her funnel."],
  chapter:["A long way from port","For six weeks the fleet has drawn its fuel from a single tanker. Now her pumps are failing, and the nearest replacement is still four days to the east."],
  map:["North Atlantic shipping lanes","A succession of Atlantic depressions has driven traffic south. The convoy must reach the pilot station before the next front closes the approaches."],
  notice:["PORT CLOSED TO SHIPPING","Thick fog has closed both channels. All sailings have been suspended. The harbour office will issue a further notice at 1600 local time."],
  communique:["COMMUNIQUÉ No. 28","The first ships of the relief convoy entered the harbour this morning. The port authorities report that unloading began shortly after sunrise."],
  complete:["The passage is open","Your escorts have brought the last supply ship into port. The harbour is open to regular traffic and the task group has been released for the voyage home."],
  choice:["A change of course","The convoy has reached the head of the sound. The pilots can take the ships through the inner channel tonight or wait for the morning tide and use the outer roadstead."],
  commander:["Rear Admiral Anton Orlov","You have been assigned command of the newly formed escort group. Your flag will fly aboard the lead cruiser from the start of the morning watch."],
  broadsheet:["FLEET SAILS AT DAWN","Eight merchant ships leave harbour under naval escort as families gather on the breakwater"],
  tabloid:["FLEET SAILS!","Our special correspondent watches the last ship slip out of harbour before first light"],
  gazette:["The northern ports return to work","The first consignment of winter stores reached the island yesterday after a crossing of eleven days."],
  cover:["THE LONG CROSSING","Seven days aboard the frigate that brought the first convoy through the winter gales."],
  weekly:["The fleet heads south","Inside the wardroom on the eve of departure"],
  broadcast:["PORT REOPENS","The first ships in a relief convoy have entered the harbour after three days at anchor."],
  signal:["ARRIVAL OF CONVOY KILO","Escort reports all eight merchant vessels at anchor in the outer roads. No casualties or damage reported."],
  flash:["Relief convoy sighted","The observer at North Point reported three vessels in the entrance to the sound. The remainder of the convoy was obscured by rain."],
  wire:["ISLAND PORT OPEN AGAIN","PORT OFFICE, WEDNESDAY. The first mail steamer in eleven days berthed shortly after dawn, bringing food, medical supplies and a replacement generator."],
  intercept:["Reopening of the island route","An evening transmission from the harbour office gives the first indication that commercial traffic will resume this week."],
  sitrep:["ISLANDS SITUATION REPORT","The pilot launch returned at 0430. Eight ships are now anchored outside the harbour and the first two berths have been cleared."],
  intel:["Prospects for the relief convoy","Port officials expect the first two ships alongside before nightfall. The arrival of a second tug has shortened the expected delay."],
  logistics:["REPLENISHMENT AT SEA","The fleet oiler has completed repairs. She will rejoin the group at first light with fuel and refrigerated stores."],
  orders:["DIRECTIVE No. 07","The escort group will assume responsibility for the safe passage of the relief convoy from the pilot station to the island harbour."],
  guidance:["ARRIVAL OF RELIEF SHIPPING","The minister has authorised confirmation that the first ships of the convoy arrived safely this morning."],
  field:["Inspection of the east pier","The inspection party reached the pier at 0715. Two bollards have torn free and the outer crane is out of service."],
  citation:["Commander James Ellis","For extraordinary heroism in directing the rescue of the crew of a stricken merchantman during a night crossing in heavy seas."],
  surrender:["Instrument of Surrender","The undersigned, acting on behalf of the forces under my command, accepts the terms of surrender set out below."],
  record:["CONVOY KILO","Eight merchant ships reached the island. Two escorts returned to the mainland for repairs."],
};
export function sampleStory(variant:string) {
  const [name,description]=stories[variant];
  return {name,description};
}
