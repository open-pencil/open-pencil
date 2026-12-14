import { encodeBinarySchema, parseSchema } from '@open-pencil/kiwi/schema-runtime'

// Synthetic tags are deliberately independent of the vendor schema. Only the
// handful of message shapes exercised below need definitions.
export const schemaBytes = encodeBinarySchema(
  parseSchema(`
struct GUID { uint sessionID; uint localID; }
struct Vec { float x; float y; }
struct Matrix { float m00; float m01; float m02; float m10; float m11; float m12; }
struct Color { float r; float g; float b; float a; }
message Parent { GUID guid = 1; string position = 2; }
message Address { GUID[] guids = 1; }
message Blob { byte[] bytes = 1; }
message Metadata { string fileSource = 1; string fontIncorrect = 2; }
message Paint { string type = 1; Color color = 2; float opacity = 3; bool visible = 4; }
message SharedStyle { string styleKey = 1; string sortPosition = 2; }
message Guide { GUID guid = 1; string axis = 2; float offset = 3; float distance = 4; }
message Font { string family = 1; string style = 2; string postscript = 3; }
message UnitValue { string units = 1; float value = 2; }
message ParagraphStyle { string listType = 1; string sourceDirectionality = 2; }
message Glyph { uint blobIndex = 1; uint firstCharacter = 2; float fontSize = 3; Vec position = 4; float advance = 5; }
message Path { uint blobIndex = 1; string windingRule = 2; }
message TextStyleData { uint styleID = 1; float fontSize = 2; }
message TextData {
  string characters = 1; ParagraphStyle[] paragraphStyle = 2; Glyph[] glyphs = 3;
  Vec layoutSize = 4; uint[] characterStyleIDs = 5; TextStyleData[] styleOverrideTable = 6;
}
message VectorStyleData { uint styleID = 1; float cornerRadius = 2; }
message VectorData { uint vectorNetworkBlob = 1; VectorStyleData[] styleOverrideTable = 2; }
message VectorPaint { uint regionId = 1; Paint[] paints = 2; }
message TrackSize { GUID id = 1; string type = 2; float value = 3; }
message PrototypeAction { float transitionDuration = 1; GUID transitionNodeID = 2; string connectionType = 3; }
message PrototypeEvent { string interactionType = 1; float transitionTimeout = 2; }
message PrototypeInteraction { GUID id = 1; PrototypeEvent event = 2; PrototypeAction[] actions = 3; }
message VariableAlias { GUID guid = 1; }
message VariableValue { float floatValue = 1; VariableAlias alias = 2; }
message VariableData { string dataType = 1; string resolvedDataType = 2; VariableValue value = 3; }
message Consumption { string variableField = 1; VariableData variableData = 2; }
message ConsumptionMap { Consumption[] entries = 1; }
message ComponentPropRef { string componentPropNodeField = 1; GUID defID = 2; }
message ComponentPropLiteral { GUID guidValue = 1; }
message SlotSymbol { GUID guid = 1; }
message SlotValue { SlotSymbol symbolIdValue = 1; }
message SlotVariable { string dataType = 1; string resolvedDataType = 2; SlotValue value = 3; }
message ComponentPropDef {
  GUID id = 1; string type = 2; ComponentPropLiteral initialValue = 3; SlotVariable varValue = 4;
}
message SymbolData { GUID symbolID = 1; PixsoNode[] symbolOverrides = 2; float uniformScaleFactor = 3; }
enum Align { LEFT = 1; RIGHT = 2; }
message PixsoNode {
  GUID guid = 1; string type = 2; string phase = 3; string name = 4; Parent parentIndex = 5;
  TextData textData = 6; Font fontName = 7; UnitValue lineHeight = 8; UnitValue letterSpacing = 9;
  Paint[] fillPaints = 10; GUID inheritFillStyleID = 11; Guide[] guides = 12; Path[] fillGeometry = 13;
  string styleType = 14; string key = 15; string version = 16; SharedStyle sharedStyleMasterData = 17;
  bool frameMaskDisabled = 18; string stackMode = 19; string stackPrimaryAlignItems = 20;
  bool autoLayoutItemReverseDraw = 21; float stackPaddingLeft = 22; float stackPaddingRight = 23;
  float stackPaddingTop = 24; float stackPaddingBottom = 25; float stackSpacing = 26;
  float stackCounterSpacing = 27; string stackWrap = 28; string stackChildPrimarySizing = 29;
  string stackChildCounterSizing = 30; string stackPrimarySizing = 31; string stackCounterSizing = 32;
  bool autoLayoutIncludeBorders = 33; PrototypeInteraction[] prototypeInteractions = 34; SymbolData symbolData = 35;
  Address guidPath = 36; bool autoLayoutAbsolutePos = 37; float opacity = 38; GUID[] gridColumns = 39;
  TrackSize[] gridColumnsSizing = 40; VectorData vectorData = 41; VectorPaint[] vectorPaints = 42;
  ComponentPropRef[] componentPropRef = 43; ConsumptionMap variableConsumptionMap = 44;
  int strokeSeed = 45; Align textAlignHorizontal = 46; GUID overrideKey = 47; bool visible = 48;
  ComponentPropDef[] componentPropDef = 49; bool internalOnly = 50; PixsoNode[] derivedSymbolData = 51;
  Vec size = 52; Matrix transform = 53;
}
message PixsoMsg {
  string type = 1; uint sessionID = 2; PixsoNode[] pixsoNodes = 3; Blob[] blobs = 4;
  string createVersion = 5; string lastOpenVersion = 6; Metadata fileMeta = 7;
}
`)
)
