import {point,type Vector} from "./entity-model";
import type {TaxiNode} from "./taxiways";

export type DeckValues=Record<string,string>;
export interface DeckZone {name:string;points:Vector[];settings:DeckValues}
export const stationTypes=["LaunchPoint","RecoveryPoint","Elevator","TaxiPoint"] as const;
export type StationType=typeof stationTypes[number];
export function stationType(name:string) {
  return stationTypes.find(t=>name.toLowerCase().startsWith(t.toLowerCase()));
}
export const stationLabels={LaunchPoint:"Takeoff",RecoveryPoint:"Landing",Elevator:"Elevator",TaxiPoint:"Taxi / parking"};
export const holdKeys=["HoldWaypoints","LargeHoldWaypoints","HelicopterHoldWaypoints"];
export const departureKeys=["PlaneInitialWaypoint","VTOLInitialWaypoint","HelicopterInitialWaypoint"];
export const circuitKeys=["CircuitWaypoints","LargeCircuitWaypoints","HelicopterCircuitWaypoints"];
export const airKeys=[...holdKeys,...departureKeys,...circuitKeys];
const sizes="SupportsSmall SupportsLarge SupportsVeryLarge";
const blocking="BlocksLaunchPoints BlocksRecoveryPoints BlocksElevators";
export const refuelPoints=["Connection","Pickup","Station"];
export const deckFields={
  HIFR:{Refuelling:"Enabled Rate MaxSeaState Helicopters"},
  FlightDeck:{
    Operations:"AircraftCapacity GroundCrewCount DeckParkSlots LaunchDelay SpawnInterval LandingWhileLaunching AllowDeckParkLoadoutChanges HasAircraftHangar",
    Aircraft:"AircraftSupported UnsupportedAircraft TransientHelipadOnly HelipadCanRefuel HelipadCanRearm HelipadBlocksSystems",
    Movement:"ForwardsTaxiVelocity BackwardsTaxiVelocity SlowTaxiVelocity LandingSpeeds LandingDirection HoldSpeed HoldStackSeparation HoldEnterDistance HelicopterHoldStackSeparation HelicopterHoldEnterDistance",
    Recovery:"MaxLandingSeaState RecoveryAssistSystem RecoveryAssistMaxLandingSeaState",
    "Stores and protection":"FlightDeck_AmmoCapacity ArmorType Integrity Collider"
  },
  LaunchPoint:{
    Aircraft:"AllowedType "+sizes,
    Takeoff:"TakeOffTime MinTakeoffLength MinTakeoffLengthLarge TakeoffRequiresFreeLaunchpoints VTOL_Rotation VTOL_Ascend VTOL_AllowedLoadouts",
    Conflicts:"BlocksLaunchPoints BlocksRecoveryPoints",
    Catapult:"CatapultLength CatapultParticles NoseGearParticles NoseGearParticlesDuration RaiseDeflector LowerDeflector LaunchProfileCurveType LaunchProfileCurveKeys TaxiPath"
  },
  RecoveryPoint:{
    Aircraft:"AllowedType SupportedClasses "+sizes,
    Landing:"AssociatedElevators LandingInterval Arrested ApproachOffset FinalApproachPath",
    Conflicts:blocking
  },
  Elevator:{
    Operations:"AssociatedLaunchPoints "+sizes+" RequiresFreeLaunchpoint RecycleTime StartsLowered SingleVehicle CloseDoorsAfterTaxi",
    Conflicts:"BlocksElevators BlocksLaunchPoints",
    Orientation:"RideRotation ReturnRotation RideRotationOverride",
    Animation:"Mesh MoveUpAnimation MoveDownAnimation HangarOpenAnimation HangarCloseAnimation HangarRetractAnimation HangarExtendAnimation"
  },
  TaxiPoint:{Parking:"IsParking ParkingElevator"},
  DeckZone:{Zone:"Type Name"}
};
export const booleanKeys=new Set(("Enabled LandingWhileLaunching AllowDeckParkLoadoutChanges HasAircraftHangar TransientHelipadOnly HelipadCanRefuel HelipadCanRearm "+sizes+
  " Arrested RequiresFreeLaunchpoint StartsLowered SingleVehicle CloseDoorsAfterTaxi IsParking").split(" "));
export const linkKeys:Record<string,StationType>={
  AssociatedLaunchPoints:"LaunchPoint",TakeoffRequiresFreeLaunchpoints:"LaunchPoint",BlocksLaunchPoints:"LaunchPoint",
  BlocksRecoveryPoints:"RecoveryPoint",BlocksElevators:"Elevator",AssociatedElevators:"Elevator",ParkingElevator:"Elevator"
};
export function propertyNames(kind:keyof typeof deckFields) {
  return Object.values(deckFields[kind]).flatMap(keys=>keys.split(" ")).concat(
    kind==="HIFR"?refuelPoints:kind==="FlightDeck"?[...holdKeys,...departureKeys,"FlightDeck_NumberOfAccountableAmmunitionCategories"]:kind==="RecoveryPoint"?circuitKeys:[]);
}
export function routePoints(text:string):Vector[] {
  if (!text) return [];
  const points=text.split("|").map(point);
  if (points.some(p=>!p)) throw Error("Expected X,Y,Z coordinates separated by |.");
  return points;
}
export function newStation(type:StationType,index:number,p:Vector):TaxiNode {
  const settings:DeckValues={};
  if (type==="LaunchPoint" || type==="RecoveryPoint") settings.AllowedType="Plane";
  return {name:type+index,positions:type==="Elevator"?{SpawnPosition:p}:{Position:p},rotation:0,settings};
}
