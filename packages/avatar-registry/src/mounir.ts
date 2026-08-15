import type { AvatarManifest } from "@1122/avatar-protocol";

export const MOUNIR_AVATAR_MANIFEST:AvatarManifest={
  schemaVersion:"1.0",id:"mounir",name:"Mounir",version:"0.1",workerRole:"digital-marketing",
  source:{provider:"Quaternius",asset:"Universal Base Characters",license:"CC0-1.0",urls:["https://quaternius.com/packs/universalbasecharacters.html","https://quaternius.com/packs/universalanimationlibrary.html"]},
  model:{path:"/avatars/mounir/base/mounir-base.glb",rig:"1122-humanoid-v1"},
  skeleton:{adapter:"quaternius",boneMap:{root:"root",hips:"pelvis",spine:"spine_01",chest:"spine_03",neck:"neck_01",head:"Head",leftShoulder:"clavicle_l",leftUpperArm:"upperarm_l",leftLowerArm:"lowerarm_l",leftHand:"hand_l",rightShoulder:"clavicle_r",rightUpperArm:"upperarm_r",rightLowerArm:"lowerarm_r",rightHand:"hand_r",leftUpperLeg:"thigh_l",leftLowerLeg:"calf_l",leftFoot:"foot_l",rightUpperLeg:"thigh_r",rightLowerLeg:"calf_r",rightFoot:"foot_r"}},
  animations:{crossfadeMs:300,clipMap:{entering:"Idle_Loop",idle:"Idle_Loop",listening:"Idle_Loop",thinking:"Idle_Loop",speaking:"Idle_Talking_Loop",presenting:"Interact",walking:"Walk_Formal_Loop",sitting:"Sitting_Idle_Loop",exiting:"Idle_Loop",listen:"Idle_Loop",think:"Idle_Loop",speak:"Idle_Talking_Loop",explain:"Interact",present:"Interact",agree:"Idle_Loop",success:"Interact",walk:"Walk_Formal_Loop",sit:"Sitting_Enter"},additiveGestures:["think","agree","disagree","explain","present","success"]},
  capabilities:{body:true,humanoidRig:true,animations:true,gestures:true,headTracking:true,eyeTracking:false,facialExpressions:false,visemes:false,speech:false},clothing:{profile:"1122-clothing-v1",canonicalArmature:"1122-humanoid-v1",restPose:"t-pose",singleArmature:true,slots:["upper-body","lower-body","feet"]},defaultOutfit:"formal-suit-01",appearance:{adapter:"native"},thumbnail:"/avatars/mounir/thumbnail/mounir.webp",defaultState:"idle",camera:{defaultDistance:4.25,defaultMode:"full-body"}
};
