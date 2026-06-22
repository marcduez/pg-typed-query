import crypto from "node:crypto"
import net from "node:net"
import type { Client } from "pg"
import type {
  DatabaseError,
  ParameterDescriptionMessage,
  RowDescriptionMessage,
} from "pg-protocol/dist/messages"
import { serialize } from "pg-protocol"
import { Parser } from "pg-protocol/dist/parser"

type StatementTypes = {
  parameterTypeIds: number[]
  resultFields: {
    columnId: number
    name: string
    tableId: number
    typeId: number
  }[]
}

export class DbStatementTypeDescriber {
  private port: number
  private host: string
  private user: string
  private database: string
  private socket = new net.Socket()
  private parser = new Parser()
  private isConnected = false

  constructor(client: Client) {
    this.port = client.port
    this.host = client.host
    this.user = client.user!
    this.database = client.database!
  }

  /**
   * Connects to the database.
   */
  async connect() {
    if (this.isConnected) {
      return
    }
    this.isConnected = true

    // Authenticate with the database.
    await new Promise<void>((resolve, reject) => {
      this.socket.once("error", reject)
      this.socket.connect(this.port, this.host, () => {
        const dataHandler = (data: Buffer) => {
          this.parser.parse(data, msg => {
            switch (msg.name) {
              case "authenticationOk":
                this.socket.off("error", reject)
                this.socket.off("data", dataHandler)
                resolve()
                break

              case "error":
                this.socket.off("error", reject)
                this.socket.off("data", dataHandler)
                reject(msg as DatabaseError)
                break
            }
          })
        }
        this.socket.on("data", dataHandler)
        this.socket.write(
          serialize.startup({
            user: this.user,
            database: this.database,
          }),
        )
      })
    })
  }

  /**
   * Returns the type IDs of the parameters and the fields of the provided statement.
   */
  async describeStatement(statement: string) {
    // Assign a random name to the statement.
    const statementName = crypto.randomUUID()

    const result = await new Promise<StatementTypes>((resolve, reject) => {
      let parameterTypeIds: StatementTypes["parameterTypeIds"] | null = null
      let resultFields: StatementTypes["resultFields"] | null = null

      const dataHandler = (data: Buffer) => {
        this.parser.parse(data, msg => {
          switch (msg.name) {
            case "parameterDescription":
              parameterTypeIds = (msg as ParameterDescriptionMessage)
                .dataTypeIDs
              break

            case "rowDescription":
              resultFields = (msg as RowDescriptionMessage).fields.map(
                field => ({
                  columnId: field.columnID,
                  name: field.name,
                  tableId: field.tableID,
                  typeId: field.dataTypeID,
                }),
              )
              break

            case "noData":
              resultFields = []
              break

            case "error":
              this.socket.off("error", reject)
              this.socket.off("data", dataHandler)
              reject(msg as DatabaseError)
              break
          }

          if (parameterTypeIds !== null && resultFields !== null) {
            this.socket.off("error", reject)
            this.socket.off("data", dataHandler)
            resolve({
              parameterTypeIds,
              resultFields: resultFields,
            })
          }
        })
      }

      this.socket.once("error", reject)
      this.socket.on("data", dataHandler)
      this.socket.write(
        Buffer.concat([
          serialize.parse({
            name: statementName,
            text: statement,
            types: [], // Let Postgres infer types automatically
          }),
          serialize.describe({
            type: "S",
            name: statementName,
          }),
          serialize.flush(),
        ]),
      )
    })

    await this.closeStatement(statementName)

    return result
  }

  /**
   * Closes the connection to the database.
   */
  async end() {
    await new Promise<void>((resolve, reject) => {
      this.socket.once("error", reject)
      this.socket.write(serialize.end())
      this.socket.end(resolve)
    })
    this.socket.destroy()
  }

  private async closeStatement(statementName: string) {
    // Clean up after ourselves by deallocating the prepared statement we created above.
    await new Promise<void>((resolve, reject) => {
      const dataHandler = (data: Buffer) => {
        this.parser.parse(data, msg => {
          switch (msg.name) {
            case "closeComplete":
              this.socket.off("error", reject)
              this.socket.off("data", dataHandler)
              resolve()
              break

            case "error":
              this.socket.off("error", reject)
              this.socket.off("data", dataHandler)
              reject(msg as DatabaseError)
              break
          }
        })
      }

      this.socket.once("error", reject)
      this.socket.on("data", dataHandler)
      this.socket.write(
        Buffer.concat([
          serialize.close({
            type: "S",
            name: statementName,
          }),
          serialize.sync(),
        ]),
      )
    })
  }
}
