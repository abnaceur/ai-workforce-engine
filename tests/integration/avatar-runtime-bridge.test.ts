import { AvatarRuntimeBridge,bindAvatarRuntimeBridge } from "@1122/avatar-core";
import type { AvatarCommand } from "@1122/avatar-protocol";
import { createDomainEvent,InMemoryEventBus } from "@1122/events";
import { describe,expect,it } from "vitest";

describe("event bus to avatar runtime integration",()=>{
  it("subscribes through the event abstraction and disconnects cleanly",async()=>{
    const bus=new InMemoryEventBus();const commands:AvatarCommand[]=[];
    const bridge=new AvatarRuntimeBridge("worker-1","mounir",{dispatch:(command)=>{commands.push(command);}});
    const unsubscribe=bindAvatarRuntimeBridge(bus,bridge);
    await bus.publish(createDomainEvent({sequence:"1",type:"worker.listening",subject:{kind:"worker",id:"worker-1"},data:{workerId:"worker-1",from:"idle",to:"waiting"}}));
    await bus.publish(createDomainEvent({sequence:"2",type:"speech.started",subject:{kind:"speech",id:"speech-1"},data:{workerId:"worker-1",speechId:"speech-1"}}));
    await bus.publish(createDomainEvent({sequence:"3",type:"speech.completed",subject:{kind:"speech",id:"speech-1"},data:{workerId:"worker-1",speechId:"speech-1"}}));
    unsubscribe();
    await bus.publish(createDomainEvent({sequence:"4",type:"tool.presentation",subject:{kind:"task",id:"task-1"},data:{workerId:"worker-1",taskId:"task-1",runId:"run-1",presentationId:"deck-1"}}));
    expect(commands.map(({command})=>command.state)).toEqual(["listening","speaking","listening"]);
  });
});
