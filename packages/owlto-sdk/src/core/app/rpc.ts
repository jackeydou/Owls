/**
 * Registers one `owlto:` method. Each host (the Electron window's IPC, a server's sockets)
 * decides who may call it and turns the result into a `Reply`, never a raw exception.
 */
export type IpcHandle = <T>(channel: string, action: (input: unknown) => T | Promise<T>) => void
