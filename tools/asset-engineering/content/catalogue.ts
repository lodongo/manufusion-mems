import type {Planned} from '../dsl';
export const SECTORS=[
 {code:'SEC-MFG',name:'Discrete manufacturing',description:'Assembly, machining and fabrication plants.'},
];
export const ASSETS=[
 {code:'AEL-AST-0001',name:'Centrifugal pump set',assetGroup:'Pumps',sectors:['SEC-MFG'],description:'Motor-driven centrifugal pump on a common baseplate.',aliases:[],assemblies:[{assemblyCode:'AEL-MOT-01',role:'Driver',quantity:'1'}]},
];
export const PLANNED_ASSEMBLIES:Planned[]=[];
