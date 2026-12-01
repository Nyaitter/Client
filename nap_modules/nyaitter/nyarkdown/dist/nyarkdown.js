var NyarkDown = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.js
  var index_exports = {};
  __export(index_exports, {
    ATTACH_ID_MAX_LENGTH: () => ATTACH_ID_MAX_LENGTH,
    BRACKET_TAG_NAMES: () => BRACKET_TAG_NAMES,
    STANDALONE_TAG_NAMES: () => STANDALONE_TAG_NAMES,
    createAttachElementRegex: () => createAttachElementRegex,
    createNyarkDownRenderer: () => createNyarkDownRenderer,
    findAttachReferences: () => findAttachReferences,
    getSafeLinkUrl: () => getSafeLinkUrl,
    isBracketCloseTagFor: () => isBracketCloseTagFor,
    renderNyarkDown: () => renderNyarkDown,
    resolveBracketTagName: () => resolveBracketTagName,
    resolveStandaloneTagName: () => resolveStandaloneTagName,
    validateNyarkDown: () => validateNyarkDown
  });

  // src/entities-data.js
  var NAMED_CHARACTER_REFERENCES = { "AElig": "\xC6", "AElig;": "\xC6", "AMP": "&", "AMP;": "&", "Aacute": "\xC1", "Aacute;": "\xC1", "Abreve;": "\u0102", "Acirc": "\xC2", "Acirc;": "\xC2", "Acy;": "\u0410", "Afr;": "\u{1D504}", "Agrave": "\xC0", "Agrave;": "\xC0", "Alpha;": "\u0391", "Amacr;": "\u0100", "And;": "\u2A53", "Aogon;": "\u0104", "Aopf;": "\u{1D538}", "ApplyFunction;": "\u2061", "Aring": "\xC5", "Aring;": "\xC5", "Ascr;": "\u{1D49C}", "Assign;": "\u2254", "Atilde": "\xC3", "Atilde;": "\xC3", "Auml": "\xC4", "Auml;": "\xC4", "Backslash;": "\u2216", "Barv;": "\u2AE7", "Barwed;": "\u2306", "Bcy;": "\u0411", "Because;": "\u2235", "Bernoullis;": "\u212C", "Beta;": "\u0392", "Bfr;": "\u{1D505}", "Bopf;": "\u{1D539}", "Breve;": "\u02D8", "Bscr;": "\u212C", "Bumpeq;": "\u224E", "CHcy;": "\u0427", "COPY": "\xA9", "COPY;": "\xA9", "Cacute;": "\u0106", "Cap;": "\u22D2", "CapitalDifferentialD;": "\u2145", "Cayleys;": "\u212D", "Ccaron;": "\u010C", "Ccedil": "\xC7", "Ccedil;": "\xC7", "Ccirc;": "\u0108", "Cconint;": "\u2230", "Cdot;": "\u010A", "Cedilla;": "\xB8", "CenterDot;": "\xB7", "Cfr;": "\u212D", "Chi;": "\u03A7", "CircleDot;": "\u2299", "CircleMinus;": "\u2296", "CirclePlus;": "\u2295", "CircleTimes;": "\u2297", "ClockwiseContourIntegral;": "\u2232", "CloseCurlyDoubleQuote;": "\u201D", "CloseCurlyQuote;": "\u2019", "Colon;": "\u2237", "Colone;": "\u2A74", "Congruent;": "\u2261", "Conint;": "\u222F", "ContourIntegral;": "\u222E", "Copf;": "\u2102", "Coproduct;": "\u2210", "CounterClockwiseContourIntegral;": "\u2233", "Cross;": "\u2A2F", "Cscr;": "\u{1D49E}", "Cup;": "\u22D3", "CupCap;": "\u224D", "DD;": "\u2145", "DDotrahd;": "\u2911", "DJcy;": "\u0402", "DScy;": "\u0405", "DZcy;": "\u040F", "Dagger;": "\u2021", "Darr;": "\u21A1", "Dashv;": "\u2AE4", "Dcaron;": "\u010E", "Dcy;": "\u0414", "Del;": "\u2207", "Delta;": "\u0394", "Dfr;": "\u{1D507}", "DiacriticalAcute;": "\xB4", "DiacriticalDot;": "\u02D9", "DiacriticalDoubleAcute;": "\u02DD", "DiacriticalGrave;": "`", "DiacriticalTilde;": "\u02DC", "Diamond;": "\u22C4", "DifferentialD;": "\u2146", "Dopf;": "\u{1D53B}", "Dot;": "\xA8", "DotDot;": "\u20DC", "DotEqual;": "\u2250", "DoubleContourIntegral;": "\u222F", "DoubleDot;": "\xA8", "DoubleDownArrow;": "\u21D3", "DoubleLeftArrow;": "\u21D0", "DoubleLeftRightArrow;": "\u21D4", "DoubleLeftTee;": "\u2AE4", "DoubleLongLeftArrow;": "\u27F8", "DoubleLongLeftRightArrow;": "\u27FA", "DoubleLongRightArrow;": "\u27F9", "DoubleRightArrow;": "\u21D2", "DoubleRightTee;": "\u22A8", "DoubleUpArrow;": "\u21D1", "DoubleUpDownArrow;": "\u21D5", "DoubleVerticalBar;": "\u2225", "DownArrow;": "\u2193", "DownArrowBar;": "\u2913", "DownArrowUpArrow;": "\u21F5", "DownBreve;": "\u0311", "DownLeftRightVector;": "\u2950", "DownLeftTeeVector;": "\u295E", "DownLeftVector;": "\u21BD", "DownLeftVectorBar;": "\u2956", "DownRightTeeVector;": "\u295F", "DownRightVector;": "\u21C1", "DownRightVectorBar;": "\u2957", "DownTee;": "\u22A4", "DownTeeArrow;": "\u21A7", "Downarrow;": "\u21D3", "Dscr;": "\u{1D49F}", "Dstrok;": "\u0110", "ENG;": "\u014A", "ETH": "\xD0", "ETH;": "\xD0", "Eacute": "\xC9", "Eacute;": "\xC9", "Ecaron;": "\u011A", "Ecirc": "\xCA", "Ecirc;": "\xCA", "Ecy;": "\u042D", "Edot;": "\u0116", "Efr;": "\u{1D508}", "Egrave": "\xC8", "Egrave;": "\xC8", "Element;": "\u2208", "Emacr;": "\u0112", "EmptySmallSquare;": "\u25FB", "EmptyVerySmallSquare;": "\u25AB", "Eogon;": "\u0118", "Eopf;": "\u{1D53C}", "Epsilon;": "\u0395", "Equal;": "\u2A75", "EqualTilde;": "\u2242", "Equilibrium;": "\u21CC", "Escr;": "\u2130", "Esim;": "\u2A73", "Eta;": "\u0397", "Euml": "\xCB", "Euml;": "\xCB", "Exists;": "\u2203", "ExponentialE;": "\u2147", "Fcy;": "\u0424", "Ffr;": "\u{1D509}", "FilledSmallSquare;": "\u25FC", "FilledVerySmallSquare;": "\u25AA", "Fopf;": "\u{1D53D}", "ForAll;": "\u2200", "Fouriertrf;": "\u2131", "Fscr;": "\u2131", "GJcy;": "\u0403", "GT": ">", "GT;": ">", "Gamma;": "\u0393", "Gammad;": "\u03DC", "Gbreve;": "\u011E", "Gcedil;": "\u0122", "Gcirc;": "\u011C", "Gcy;": "\u0413", "Gdot;": "\u0120", "Gfr;": "\u{1D50A}", "Gg;": "\u22D9", "Gopf;": "\u{1D53E}", "GreaterEqual;": "\u2265", "GreaterEqualLess;": "\u22DB", "GreaterFullEqual;": "\u2267", "GreaterGreater;": "\u2AA2", "GreaterLess;": "\u2277", "GreaterSlantEqual;": "\u2A7E", "GreaterTilde;": "\u2273", "Gscr;": "\u{1D4A2}", "Gt;": "\u226B", "HARDcy;": "\u042A", "Hacek;": "\u02C7", "Hat;": "^", "Hcirc;": "\u0124", "Hfr;": "\u210C", "HilbertSpace;": "\u210B", "Hopf;": "\u210D", "HorizontalLine;": "\u2500", "Hscr;": "\u210B", "Hstrok;": "\u0126", "HumpDownHump;": "\u224E", "HumpEqual;": "\u224F", "IEcy;": "\u0415", "IJlig;": "\u0132", "IOcy;": "\u0401", "Iacute": "\xCD", "Iacute;": "\xCD", "Icirc": "\xCE", "Icirc;": "\xCE", "Icy;": "\u0418", "Idot;": "\u0130", "Ifr;": "\u2111", "Igrave": "\xCC", "Igrave;": "\xCC", "Im;": "\u2111", "Imacr;": "\u012A", "ImaginaryI;": "\u2148", "Implies;": "\u21D2", "Int;": "\u222C", "Integral;": "\u222B", "Intersection;": "\u22C2", "InvisibleComma;": "\u2063", "InvisibleTimes;": "\u2062", "Iogon;": "\u012E", "Iopf;": "\u{1D540}", "Iota;": "\u0399", "Iscr;": "\u2110", "Itilde;": "\u0128", "Iukcy;": "\u0406", "Iuml": "\xCF", "Iuml;": "\xCF", "Jcirc;": "\u0134", "Jcy;": "\u0419", "Jfr;": "\u{1D50D}", "Jopf;": "\u{1D541}", "Jscr;": "\u{1D4A5}", "Jsercy;": "\u0408", "Jukcy;": "\u0404", "KHcy;": "\u0425", "KJcy;": "\u040C", "Kappa;": "\u039A", "Kcedil;": "\u0136", "Kcy;": "\u041A", "Kfr;": "\u{1D50E}", "Kopf;": "\u{1D542}", "Kscr;": "\u{1D4A6}", "LJcy;": "\u0409", "LT": "<", "LT;": "<", "Lacute;": "\u0139", "Lambda;": "\u039B", "Lang;": "\u27EA", "Laplacetrf;": "\u2112", "Larr;": "\u219E", "Lcaron;": "\u013D", "Lcedil;": "\u013B", "Lcy;": "\u041B", "LeftAngleBracket;": "\u27E8", "LeftArrow;": "\u2190", "LeftArrowBar;": "\u21E4", "LeftArrowRightArrow;": "\u21C6", "LeftCeiling;": "\u2308", "LeftDoubleBracket;": "\u27E6", "LeftDownTeeVector;": "\u2961", "LeftDownVector;": "\u21C3", "LeftDownVectorBar;": "\u2959", "LeftFloor;": "\u230A", "LeftRightArrow;": "\u2194", "LeftRightVector;": "\u294E", "LeftTee;": "\u22A3", "LeftTeeArrow;": "\u21A4", "LeftTeeVector;": "\u295A", "LeftTriangle;": "\u22B2", "LeftTriangleBar;": "\u29CF", "LeftTriangleEqual;": "\u22B4", "LeftUpDownVector;": "\u2951", "LeftUpTeeVector;": "\u2960", "LeftUpVector;": "\u21BF", "LeftUpVectorBar;": "\u2958", "LeftVector;": "\u21BC", "LeftVectorBar;": "\u2952", "Leftarrow;": "\u21D0", "Leftrightarrow;": "\u21D4", "LessEqualGreater;": "\u22DA", "LessFullEqual;": "\u2266", "LessGreater;": "\u2276", "LessLess;": "\u2AA1", "LessSlantEqual;": "\u2A7D", "LessTilde;": "\u2272", "Lfr;": "\u{1D50F}", "Ll;": "\u22D8", "Lleftarrow;": "\u21DA", "Lmidot;": "\u013F", "LongLeftArrow;": "\u27F5", "LongLeftRightArrow;": "\u27F7", "LongRightArrow;": "\u27F6", "Longleftarrow;": "\u27F8", "Longleftrightarrow;": "\u27FA", "Longrightarrow;": "\u27F9", "Lopf;": "\u{1D543}", "LowerLeftArrow;": "\u2199", "LowerRightArrow;": "\u2198", "Lscr;": "\u2112", "Lsh;": "\u21B0", "Lstrok;": "\u0141", "Lt;": "\u226A", "Map;": "\u2905", "Mcy;": "\u041C", "MediumSpace;": "\u205F", "Mellintrf;": "\u2133", "Mfr;": "\u{1D510}", "MinusPlus;": "\u2213", "Mopf;": "\u{1D544}", "Mscr;": "\u2133", "Mu;": "\u039C", "NJcy;": "\u040A", "Nacute;": "\u0143", "Ncaron;": "\u0147", "Ncedil;": "\u0145", "Ncy;": "\u041D", "NegativeMediumSpace;": "\u200B", "NegativeThickSpace;": "\u200B", "NegativeThinSpace;": "\u200B", "NegativeVeryThinSpace;": "\u200B", "NestedGreaterGreater;": "\u226B", "NestedLessLess;": "\u226A", "NewLine;": "\n", "Nfr;": "\u{1D511}", "NoBreak;": "\u2060", "NonBreakingSpace;": "\xA0", "Nopf;": "\u2115", "Not;": "\u2AEC", "NotCongruent;": "\u2262", "NotCupCap;": "\u226D", "NotDoubleVerticalBar;": "\u2226", "NotElement;": "\u2209", "NotEqual;": "\u2260", "NotEqualTilde;": "\u2242\u0338", "NotExists;": "\u2204", "NotGreater;": "\u226F", "NotGreaterEqual;": "\u2271", "NotGreaterFullEqual;": "\u2267\u0338", "NotGreaterGreater;": "\u226B\u0338", "NotGreaterLess;": "\u2279", "NotGreaterSlantEqual;": "\u2A7E\u0338", "NotGreaterTilde;": "\u2275", "NotHumpDownHump;": "\u224E\u0338", "NotHumpEqual;": "\u224F\u0338", "NotLeftTriangle;": "\u22EA", "NotLeftTriangleBar;": "\u29CF\u0338", "NotLeftTriangleEqual;": "\u22EC", "NotLess;": "\u226E", "NotLessEqual;": "\u2270", "NotLessGreater;": "\u2278", "NotLessLess;": "\u226A\u0338", "NotLessSlantEqual;": "\u2A7D\u0338", "NotLessTilde;": "\u2274", "NotNestedGreaterGreater;": "\u2AA2\u0338", "NotNestedLessLess;": "\u2AA1\u0338", "NotPrecedes;": "\u2280", "NotPrecedesEqual;": "\u2AAF\u0338", "NotPrecedesSlantEqual;": "\u22E0", "NotReverseElement;": "\u220C", "NotRightTriangle;": "\u22EB", "NotRightTriangleBar;": "\u29D0\u0338", "NotRightTriangleEqual;": "\u22ED", "NotSquareSubset;": "\u228F\u0338", "NotSquareSubsetEqual;": "\u22E2", "NotSquareSuperset;": "\u2290\u0338", "NotSquareSupersetEqual;": "\u22E3", "NotSubset;": "\u2282\u20D2", "NotSubsetEqual;": "\u2288", "NotSucceeds;": "\u2281", "NotSucceedsEqual;": "\u2AB0\u0338", "NotSucceedsSlantEqual;": "\u22E1", "NotSucceedsTilde;": "\u227F\u0338", "NotSuperset;": "\u2283\u20D2", "NotSupersetEqual;": "\u2289", "NotTilde;": "\u2241", "NotTildeEqual;": "\u2244", "NotTildeFullEqual;": "\u2247", "NotTildeTilde;": "\u2249", "NotVerticalBar;": "\u2224", "Nscr;": "\u{1D4A9}", "Ntilde": "\xD1", "Ntilde;": "\xD1", "Nu;": "\u039D", "OElig;": "\u0152", "Oacute": "\xD3", "Oacute;": "\xD3", "Ocirc": "\xD4", "Ocirc;": "\xD4", "Ocy;": "\u041E", "Odblac;": "\u0150", "Ofr;": "\u{1D512}", "Ograve": "\xD2", "Ograve;": "\xD2", "Omacr;": "\u014C", "Omega;": "\u03A9", "Omicron;": "\u039F", "Oopf;": "\u{1D546}", "OpenCurlyDoubleQuote;": "\u201C", "OpenCurlyQuote;": "\u2018", "Or;": "\u2A54", "Oscr;": "\u{1D4AA}", "Oslash": "\xD8", "Oslash;": "\xD8", "Otilde": "\xD5", "Otilde;": "\xD5", "Otimes;": "\u2A37", "Ouml": "\xD6", "Ouml;": "\xD6", "OverBar;": "\u203E", "OverBrace;": "\u23DE", "OverBracket;": "\u23B4", "OverParenthesis;": "\u23DC", "PartialD;": "\u2202", "Pcy;": "\u041F", "Pfr;": "\u{1D513}", "Phi;": "\u03A6", "Pi;": "\u03A0", "PlusMinus;": "\xB1", "Poincareplane;": "\u210C", "Popf;": "\u2119", "Pr;": "\u2ABB", "Precedes;": "\u227A", "PrecedesEqual;": "\u2AAF", "PrecedesSlantEqual;": "\u227C", "PrecedesTilde;": "\u227E", "Prime;": "\u2033", "Product;": "\u220F", "Proportion;": "\u2237", "Proportional;": "\u221D", "Pscr;": "\u{1D4AB}", "Psi;": "\u03A8", "QUOT": '"', "QUOT;": '"', "Qfr;": "\u{1D514}", "Qopf;": "\u211A", "Qscr;": "\u{1D4AC}", "RBarr;": "\u2910", "REG": "\xAE", "REG;": "\xAE", "Racute;": "\u0154", "Rang;": "\u27EB", "Rarr;": "\u21A0", "Rarrtl;": "\u2916", "Rcaron;": "\u0158", "Rcedil;": "\u0156", "Rcy;": "\u0420", "Re;": "\u211C", "ReverseElement;": "\u220B", "ReverseEquilibrium;": "\u21CB", "ReverseUpEquilibrium;": "\u296F", "Rfr;": "\u211C", "Rho;": "\u03A1", "RightAngleBracket;": "\u27E9", "RightArrow;": "\u2192", "RightArrowBar;": "\u21E5", "RightArrowLeftArrow;": "\u21C4", "RightCeiling;": "\u2309", "RightDoubleBracket;": "\u27E7", "RightDownTeeVector;": "\u295D", "RightDownVector;": "\u21C2", "RightDownVectorBar;": "\u2955", "RightFloor;": "\u230B", "RightTee;": "\u22A2", "RightTeeArrow;": "\u21A6", "RightTeeVector;": "\u295B", "RightTriangle;": "\u22B3", "RightTriangleBar;": "\u29D0", "RightTriangleEqual;": "\u22B5", "RightUpDownVector;": "\u294F", "RightUpTeeVector;": "\u295C", "RightUpVector;": "\u21BE", "RightUpVectorBar;": "\u2954", "RightVector;": "\u21C0", "RightVectorBar;": "\u2953", "Rightarrow;": "\u21D2", "Ropf;": "\u211D", "RoundImplies;": "\u2970", "Rrightarrow;": "\u21DB", "Rscr;": "\u211B", "Rsh;": "\u21B1", "RuleDelayed;": "\u29F4", "SHCHcy;": "\u0429", "SHcy;": "\u0428", "SOFTcy;": "\u042C", "Sacute;": "\u015A", "Sc;": "\u2ABC", "Scaron;": "\u0160", "Scedil;": "\u015E", "Scirc;": "\u015C", "Scy;": "\u0421", "Sfr;": "\u{1D516}", "ShortDownArrow;": "\u2193", "ShortLeftArrow;": "\u2190", "ShortRightArrow;": "\u2192", "ShortUpArrow;": "\u2191", "Sigma;": "\u03A3", "SmallCircle;": "\u2218", "Sopf;": "\u{1D54A}", "Sqrt;": "\u221A", "Square;": "\u25A1", "SquareIntersection;": "\u2293", "SquareSubset;": "\u228F", "SquareSubsetEqual;": "\u2291", "SquareSuperset;": "\u2290", "SquareSupersetEqual;": "\u2292", "SquareUnion;": "\u2294", "Sscr;": "\u{1D4AE}", "Star;": "\u22C6", "Sub;": "\u22D0", "Subset;": "\u22D0", "SubsetEqual;": "\u2286", "Succeeds;": "\u227B", "SucceedsEqual;": "\u2AB0", "SucceedsSlantEqual;": "\u227D", "SucceedsTilde;": "\u227F", "SuchThat;": "\u220B", "Sum;": "\u2211", "Sup;": "\u22D1", "Superset;": "\u2283", "SupersetEqual;": "\u2287", "Supset;": "\u22D1", "THORN": "\xDE", "THORN;": "\xDE", "TRADE;": "\u2122", "TSHcy;": "\u040B", "TScy;": "\u0426", "Tab;": "	", "Tau;": "\u03A4", "Tcaron;": "\u0164", "Tcedil;": "\u0162", "Tcy;": "\u0422", "Tfr;": "\u{1D517}", "Therefore;": "\u2234", "Theta;": "\u0398", "ThickSpace;": "\u205F\u200A", "ThinSpace;": "\u2009", "Tilde;": "\u223C", "TildeEqual;": "\u2243", "TildeFullEqual;": "\u2245", "TildeTilde;": "\u2248", "Topf;": "\u{1D54B}", "TripleDot;": "\u20DB", "Tscr;": "\u{1D4AF}", "Tstrok;": "\u0166", "Uacute": "\xDA", "Uacute;": "\xDA", "Uarr;": "\u219F", "Uarrocir;": "\u2949", "Ubrcy;": "\u040E", "Ubreve;": "\u016C", "Ucirc": "\xDB", "Ucirc;": "\xDB", "Ucy;": "\u0423", "Udblac;": "\u0170", "Ufr;": "\u{1D518}", "Ugrave": "\xD9", "Ugrave;": "\xD9", "Umacr;": "\u016A", "UnderBar;": "_", "UnderBrace;": "\u23DF", "UnderBracket;": "\u23B5", "UnderParenthesis;": "\u23DD", "Union;": "\u22C3", "UnionPlus;": "\u228E", "Uogon;": "\u0172", "Uopf;": "\u{1D54C}", "UpArrow;": "\u2191", "UpArrowBar;": "\u2912", "UpArrowDownArrow;": "\u21C5", "UpDownArrow;": "\u2195", "UpEquilibrium;": "\u296E", "UpTee;": "\u22A5", "UpTeeArrow;": "\u21A5", "Uparrow;": "\u21D1", "Updownarrow;": "\u21D5", "UpperLeftArrow;": "\u2196", "UpperRightArrow;": "\u2197", "Upsi;": "\u03D2", "Upsilon;": "\u03A5", "Uring;": "\u016E", "Uscr;": "\u{1D4B0}", "Utilde;": "\u0168", "Uuml": "\xDC", "Uuml;": "\xDC", "VDash;": "\u22AB", "Vbar;": "\u2AEB", "Vcy;": "\u0412", "Vdash;": "\u22A9", "Vdashl;": "\u2AE6", "Vee;": "\u22C1", "Verbar;": "\u2016", "Vert;": "\u2016", "VerticalBar;": "\u2223", "VerticalLine;": "|", "VerticalSeparator;": "\u2758", "VerticalTilde;": "\u2240", "VeryThinSpace;": "\u200A", "Vfr;": "\u{1D519}", "Vopf;": "\u{1D54D}", "Vscr;": "\u{1D4B1}", "Vvdash;": "\u22AA", "Wcirc;": "\u0174", "Wedge;": "\u22C0", "Wfr;": "\u{1D51A}", "Wopf;": "\u{1D54E}", "Wscr;": "\u{1D4B2}", "Xfr;": "\u{1D51B}", "Xi;": "\u039E", "Xopf;": "\u{1D54F}", "Xscr;": "\u{1D4B3}", "YAcy;": "\u042F", "YIcy;": "\u0407", "YUcy;": "\u042E", "Yacute": "\xDD", "Yacute;": "\xDD", "Ycirc;": "\u0176", "Ycy;": "\u042B", "Yfr;": "\u{1D51C}", "Yopf;": "\u{1D550}", "Yscr;": "\u{1D4B4}", "Yuml;": "\u0178", "ZHcy;": "\u0416", "Zacute;": "\u0179", "Zcaron;": "\u017D", "Zcy;": "\u0417", "Zdot;": "\u017B", "ZeroWidthSpace;": "\u200B", "Zeta;": "\u0396", "Zfr;": "\u2128", "Zopf;": "\u2124", "Zscr;": "\u{1D4B5}", "aacute": "\xE1", "aacute;": "\xE1", "abreve;": "\u0103", "ac;": "\u223E", "acE;": "\u223E\u0333", "acd;": "\u223F", "acirc": "\xE2", "acirc;": "\xE2", "acute": "\xB4", "acute;": "\xB4", "acy;": "\u0430", "aelig": "\xE6", "aelig;": "\xE6", "af;": "\u2061", "afr;": "\u{1D51E}", "agrave": "\xE0", "agrave;": "\xE0", "alefsym;": "\u2135", "aleph;": "\u2135", "alpha;": "\u03B1", "amacr;": "\u0101", "amalg;": "\u2A3F", "amp": "&", "amp;": "&", "and;": "\u2227", "andand;": "\u2A55", "andd;": "\u2A5C", "andslope;": "\u2A58", "andv;": "\u2A5A", "ang;": "\u2220", "ange;": "\u29A4", "angle;": "\u2220", "angmsd;": "\u2221", "angmsdaa;": "\u29A8", "angmsdab;": "\u29A9", "angmsdac;": "\u29AA", "angmsdad;": "\u29AB", "angmsdae;": "\u29AC", "angmsdaf;": "\u29AD", "angmsdag;": "\u29AE", "angmsdah;": "\u29AF", "angrt;": "\u221F", "angrtvb;": "\u22BE", "angrtvbd;": "\u299D", "angsph;": "\u2222", "angst;": "\xC5", "angzarr;": "\u237C", "aogon;": "\u0105", "aopf;": "\u{1D552}", "ap;": "\u2248", "apE;": "\u2A70", "apacir;": "\u2A6F", "ape;": "\u224A", "apid;": "\u224B", "apos;": "'", "approx;": "\u2248", "approxeq;": "\u224A", "aring": "\xE5", "aring;": "\xE5", "ascr;": "\u{1D4B6}", "ast;": "*", "asymp;": "\u2248", "asympeq;": "\u224D", "atilde": "\xE3", "atilde;": "\xE3", "auml": "\xE4", "auml;": "\xE4", "awconint;": "\u2233", "awint;": "\u2A11", "bNot;": "\u2AED", "backcong;": "\u224C", "backepsilon;": "\u03F6", "backprime;": "\u2035", "backsim;": "\u223D", "backsimeq;": "\u22CD", "barvee;": "\u22BD", "barwed;": "\u2305", "barwedge;": "\u2305", "bbrk;": "\u23B5", "bbrktbrk;": "\u23B6", "bcong;": "\u224C", "bcy;": "\u0431", "bdquo;": "\u201E", "becaus;": "\u2235", "because;": "\u2235", "bemptyv;": "\u29B0", "bepsi;": "\u03F6", "bernou;": "\u212C", "beta;": "\u03B2", "beth;": "\u2136", "between;": "\u226C", "bfr;": "\u{1D51F}", "bigcap;": "\u22C2", "bigcirc;": "\u25EF", "bigcup;": "\u22C3", "bigodot;": "\u2A00", "bigoplus;": "\u2A01", "bigotimes;": "\u2A02", "bigsqcup;": "\u2A06", "bigstar;": "\u2605", "bigtriangledown;": "\u25BD", "bigtriangleup;": "\u25B3", "biguplus;": "\u2A04", "bigvee;": "\u22C1", "bigwedge;": "\u22C0", "bkarow;": "\u290D", "blacklozenge;": "\u29EB", "blacksquare;": "\u25AA", "blacktriangle;": "\u25B4", "blacktriangledown;": "\u25BE", "blacktriangleleft;": "\u25C2", "blacktriangleright;": "\u25B8", "blank;": "\u2423", "blk12;": "\u2592", "blk14;": "\u2591", "blk34;": "\u2593", "block;": "\u2588", "bne;": "=\u20E5", "bnequiv;": "\u2261\u20E5", "bnot;": "\u2310", "bopf;": "\u{1D553}", "bot;": "\u22A5", "bottom;": "\u22A5", "bowtie;": "\u22C8", "boxDL;": "\u2557", "boxDR;": "\u2554", "boxDl;": "\u2556", "boxDr;": "\u2553", "boxH;": "\u2550", "boxHD;": "\u2566", "boxHU;": "\u2569", "boxHd;": "\u2564", "boxHu;": "\u2567", "boxUL;": "\u255D", "boxUR;": "\u255A", "boxUl;": "\u255C", "boxUr;": "\u2559", "boxV;": "\u2551", "boxVH;": "\u256C", "boxVL;": "\u2563", "boxVR;": "\u2560", "boxVh;": "\u256B", "boxVl;": "\u2562", "boxVr;": "\u255F", "boxbox;": "\u29C9", "boxdL;": "\u2555", "boxdR;": "\u2552", "boxdl;": "\u2510", "boxdr;": "\u250C", "boxh;": "\u2500", "boxhD;": "\u2565", "boxhU;": "\u2568", "boxhd;": "\u252C", "boxhu;": "\u2534", "boxminus;": "\u229F", "boxplus;": "\u229E", "boxtimes;": "\u22A0", "boxuL;": "\u255B", "boxuR;": "\u2558", "boxul;": "\u2518", "boxur;": "\u2514", "boxv;": "\u2502", "boxvH;": "\u256A", "boxvL;": "\u2561", "boxvR;": "\u255E", "boxvh;": "\u253C", "boxvl;": "\u2524", "boxvr;": "\u251C", "bprime;": "\u2035", "breve;": "\u02D8", "brvbar": "\xA6", "brvbar;": "\xA6", "bscr;": "\u{1D4B7}", "bsemi;": "\u204F", "bsim;": "\u223D", "bsime;": "\u22CD", "bsol;": "\\", "bsolb;": "\u29C5", "bsolhsub;": "\u27C8", "bull;": "\u2022", "bullet;": "\u2022", "bump;": "\u224E", "bumpE;": "\u2AAE", "bumpe;": "\u224F", "bumpeq;": "\u224F", "cacute;": "\u0107", "cap;": "\u2229", "capand;": "\u2A44", "capbrcup;": "\u2A49", "capcap;": "\u2A4B", "capcup;": "\u2A47", "capdot;": "\u2A40", "caps;": "\u2229\uFE00", "caret;": "\u2041", "caron;": "\u02C7", "ccaps;": "\u2A4D", "ccaron;": "\u010D", "ccedil": "\xE7", "ccedil;": "\xE7", "ccirc;": "\u0109", "ccups;": "\u2A4C", "ccupssm;": "\u2A50", "cdot;": "\u010B", "cedil": "\xB8", "cedil;": "\xB8", "cemptyv;": "\u29B2", "cent": "\xA2", "cent;": "\xA2", "centerdot;": "\xB7", "cfr;": "\u{1D520}", "chcy;": "\u0447", "check;": "\u2713", "checkmark;": "\u2713", "chi;": "\u03C7", "cir;": "\u25CB", "cirE;": "\u29C3", "circ;": "\u02C6", "circeq;": "\u2257", "circlearrowleft;": "\u21BA", "circlearrowright;": "\u21BB", "circledR;": "\xAE", "circledS;": "\u24C8", "circledast;": "\u229B", "circledcirc;": "\u229A", "circleddash;": "\u229D", "cire;": "\u2257", "cirfnint;": "\u2A10", "cirmid;": "\u2AEF", "cirscir;": "\u29C2", "clubs;": "\u2663", "clubsuit;": "\u2663", "colon;": ":", "colone;": "\u2254", "coloneq;": "\u2254", "comma;": ",", "commat;": "@", "comp;": "\u2201", "compfn;": "\u2218", "complement;": "\u2201", "complexes;": "\u2102", "cong;": "\u2245", "congdot;": "\u2A6D", "conint;": "\u222E", "copf;": "\u{1D554}", "coprod;": "\u2210", "copy": "\xA9", "copy;": "\xA9", "copysr;": "\u2117", "crarr;": "\u21B5", "cross;": "\u2717", "cscr;": "\u{1D4B8}", "csub;": "\u2ACF", "csube;": "\u2AD1", "csup;": "\u2AD0", "csupe;": "\u2AD2", "ctdot;": "\u22EF", "cudarrl;": "\u2938", "cudarrr;": "\u2935", "cuepr;": "\u22DE", "cuesc;": "\u22DF", "cularr;": "\u21B6", "cularrp;": "\u293D", "cup;": "\u222A", "cupbrcap;": "\u2A48", "cupcap;": "\u2A46", "cupcup;": "\u2A4A", "cupdot;": "\u228D", "cupor;": "\u2A45", "cups;": "\u222A\uFE00", "curarr;": "\u21B7", "curarrm;": "\u293C", "curlyeqprec;": "\u22DE", "curlyeqsucc;": "\u22DF", "curlyvee;": "\u22CE", "curlywedge;": "\u22CF", "curren": "\xA4", "curren;": "\xA4", "curvearrowleft;": "\u21B6", "curvearrowright;": "\u21B7", "cuvee;": "\u22CE", "cuwed;": "\u22CF", "cwconint;": "\u2232", "cwint;": "\u2231", "cylcty;": "\u232D", "dArr;": "\u21D3", "dHar;": "\u2965", "dagger;": "\u2020", "daleth;": "\u2138", "darr;": "\u2193", "dash;": "\u2010", "dashv;": "\u22A3", "dbkarow;": "\u290F", "dblac;": "\u02DD", "dcaron;": "\u010F", "dcy;": "\u0434", "dd;": "\u2146", "ddagger;": "\u2021", "ddarr;": "\u21CA", "ddotseq;": "\u2A77", "deg": "\xB0", "deg;": "\xB0", "delta;": "\u03B4", "demptyv;": "\u29B1", "dfisht;": "\u297F", "dfr;": "\u{1D521}", "dharl;": "\u21C3", "dharr;": "\u21C2", "diam;": "\u22C4", "diamond;": "\u22C4", "diamondsuit;": "\u2666", "diams;": "\u2666", "die;": "\xA8", "digamma;": "\u03DD", "disin;": "\u22F2", "div;": "\xF7", "divide": "\xF7", "divide;": "\xF7", "divideontimes;": "\u22C7", "divonx;": "\u22C7", "djcy;": "\u0452", "dlcorn;": "\u231E", "dlcrop;": "\u230D", "dollar;": "$", "dopf;": "\u{1D555}", "dot;": "\u02D9", "doteq;": "\u2250", "doteqdot;": "\u2251", "dotminus;": "\u2238", "dotplus;": "\u2214", "dotsquare;": "\u22A1", "doublebarwedge;": "\u2306", "downarrow;": "\u2193", "downdownarrows;": "\u21CA", "downharpoonleft;": "\u21C3", "downharpoonright;": "\u21C2", "drbkarow;": "\u2910", "drcorn;": "\u231F", "drcrop;": "\u230C", "dscr;": "\u{1D4B9}", "dscy;": "\u0455", "dsol;": "\u29F6", "dstrok;": "\u0111", "dtdot;": "\u22F1", "dtri;": "\u25BF", "dtrif;": "\u25BE", "duarr;": "\u21F5", "duhar;": "\u296F", "dwangle;": "\u29A6", "dzcy;": "\u045F", "dzigrarr;": "\u27FF", "eDDot;": "\u2A77", "eDot;": "\u2251", "eacute": "\xE9", "eacute;": "\xE9", "easter;": "\u2A6E", "ecaron;": "\u011B", "ecir;": "\u2256", "ecirc": "\xEA", "ecirc;": "\xEA", "ecolon;": "\u2255", "ecy;": "\u044D", "edot;": "\u0117", "ee;": "\u2147", "efDot;": "\u2252", "efr;": "\u{1D522}", "eg;": "\u2A9A", "egrave": "\xE8", "egrave;": "\xE8", "egs;": "\u2A96", "egsdot;": "\u2A98", "el;": "\u2A99", "elinters;": "\u23E7", "ell;": "\u2113", "els;": "\u2A95", "elsdot;": "\u2A97", "emacr;": "\u0113", "empty;": "\u2205", "emptyset;": "\u2205", "emptyv;": "\u2205", "emsp13;": "\u2004", "emsp14;": "\u2005", "emsp;": "\u2003", "eng;": "\u014B", "ensp;": "\u2002", "eogon;": "\u0119", "eopf;": "\u{1D556}", "epar;": "\u22D5", "eparsl;": "\u29E3", "eplus;": "\u2A71", "epsi;": "\u03B5", "epsilon;": "\u03B5", "epsiv;": "\u03F5", "eqcirc;": "\u2256", "eqcolon;": "\u2255", "eqsim;": "\u2242", "eqslantgtr;": "\u2A96", "eqslantless;": "\u2A95", "equals;": "=", "equest;": "\u225F", "equiv;": "\u2261", "equivDD;": "\u2A78", "eqvparsl;": "\u29E5", "erDot;": "\u2253", "erarr;": "\u2971", "escr;": "\u212F", "esdot;": "\u2250", "esim;": "\u2242", "eta;": "\u03B7", "eth": "\xF0", "eth;": "\xF0", "euml": "\xEB", "euml;": "\xEB", "euro;": "\u20AC", "excl;": "!", "exist;": "\u2203", "expectation;": "\u2130", "exponentiale;": "\u2147", "fallingdotseq;": "\u2252", "fcy;": "\u0444", "female;": "\u2640", "ffilig;": "\uFB03", "fflig;": "\uFB00", "ffllig;": "\uFB04", "ffr;": "\u{1D523}", "filig;": "\uFB01", "fjlig;": "fj", "flat;": "\u266D", "fllig;": "\uFB02", "fltns;": "\u25B1", "fnof;": "\u0192", "fopf;": "\u{1D557}", "forall;": "\u2200", "fork;": "\u22D4", "forkv;": "\u2AD9", "fpartint;": "\u2A0D", "frac12": "\xBD", "frac12;": "\xBD", "frac13;": "\u2153", "frac14": "\xBC", "frac14;": "\xBC", "frac15;": "\u2155", "frac16;": "\u2159", "frac18;": "\u215B", "frac23;": "\u2154", "frac25;": "\u2156", "frac34": "\xBE", "frac34;": "\xBE", "frac35;": "\u2157", "frac38;": "\u215C", "frac45;": "\u2158", "frac56;": "\u215A", "frac58;": "\u215D", "frac78;": "\u215E", "frasl;": "\u2044", "frown;": "\u2322", "fscr;": "\u{1D4BB}", "gE;": "\u2267", "gEl;": "\u2A8C", "gacute;": "\u01F5", "gamma;": "\u03B3", "gammad;": "\u03DD", "gap;": "\u2A86", "gbreve;": "\u011F", "gcirc;": "\u011D", "gcy;": "\u0433", "gdot;": "\u0121", "ge;": "\u2265", "gel;": "\u22DB", "geq;": "\u2265", "geqq;": "\u2267", "geqslant;": "\u2A7E", "ges;": "\u2A7E", "gescc;": "\u2AA9", "gesdot;": "\u2A80", "gesdoto;": "\u2A82", "gesdotol;": "\u2A84", "gesl;": "\u22DB\uFE00", "gesles;": "\u2A94", "gfr;": "\u{1D524}", "gg;": "\u226B", "ggg;": "\u22D9", "gimel;": "\u2137", "gjcy;": "\u0453", "gl;": "\u2277", "glE;": "\u2A92", "gla;": "\u2AA5", "glj;": "\u2AA4", "gnE;": "\u2269", "gnap;": "\u2A8A", "gnapprox;": "\u2A8A", "gne;": "\u2A88", "gneq;": "\u2A88", "gneqq;": "\u2269", "gnsim;": "\u22E7", "gopf;": "\u{1D558}", "grave;": "`", "gscr;": "\u210A", "gsim;": "\u2273", "gsime;": "\u2A8E", "gsiml;": "\u2A90", "gt": ">", "gt;": ">", "gtcc;": "\u2AA7", "gtcir;": "\u2A7A", "gtdot;": "\u22D7", "gtlPar;": "\u2995", "gtquest;": "\u2A7C", "gtrapprox;": "\u2A86", "gtrarr;": "\u2978", "gtrdot;": "\u22D7", "gtreqless;": "\u22DB", "gtreqqless;": "\u2A8C", "gtrless;": "\u2277", "gtrsim;": "\u2273", "gvertneqq;": "\u2269\uFE00", "gvnE;": "\u2269\uFE00", "hArr;": "\u21D4", "hairsp;": "\u200A", "half;": "\xBD", "hamilt;": "\u210B", "hardcy;": "\u044A", "harr;": "\u2194", "harrcir;": "\u2948", "harrw;": "\u21AD", "hbar;": "\u210F", "hcirc;": "\u0125", "hearts;": "\u2665", "heartsuit;": "\u2665", "hellip;": "\u2026", "hercon;": "\u22B9", "hfr;": "\u{1D525}", "hksearow;": "\u2925", "hkswarow;": "\u2926", "hoarr;": "\u21FF", "homtht;": "\u223B", "hookleftarrow;": "\u21A9", "hookrightarrow;": "\u21AA", "hopf;": "\u{1D559}", "horbar;": "\u2015", "hscr;": "\u{1D4BD}", "hslash;": "\u210F", "hstrok;": "\u0127", "hybull;": "\u2043", "hyphen;": "\u2010", "iacute": "\xED", "iacute;": "\xED", "ic;": "\u2063", "icirc": "\xEE", "icirc;": "\xEE", "icy;": "\u0438", "iecy;": "\u0435", "iexcl": "\xA1", "iexcl;": "\xA1", "iff;": "\u21D4", "ifr;": "\u{1D526}", "igrave": "\xEC", "igrave;": "\xEC", "ii;": "\u2148", "iiiint;": "\u2A0C", "iiint;": "\u222D", "iinfin;": "\u29DC", "iiota;": "\u2129", "ijlig;": "\u0133", "imacr;": "\u012B", "image;": "\u2111", "imagline;": "\u2110", "imagpart;": "\u2111", "imath;": "\u0131", "imof;": "\u22B7", "imped;": "\u01B5", "in;": "\u2208", "incare;": "\u2105", "infin;": "\u221E", "infintie;": "\u29DD", "inodot;": "\u0131", "int;": "\u222B", "intcal;": "\u22BA", "integers;": "\u2124", "intercal;": "\u22BA", "intlarhk;": "\u2A17", "intprod;": "\u2A3C", "iocy;": "\u0451", "iogon;": "\u012F", "iopf;": "\u{1D55A}", "iota;": "\u03B9", "iprod;": "\u2A3C", "iquest": "\xBF", "iquest;": "\xBF", "iscr;": "\u{1D4BE}", "isin;": "\u2208", "isinE;": "\u22F9", "isindot;": "\u22F5", "isins;": "\u22F4", "isinsv;": "\u22F3", "isinv;": "\u2208", "it;": "\u2062", "itilde;": "\u0129", "iukcy;": "\u0456", "iuml": "\xEF", "iuml;": "\xEF", "jcirc;": "\u0135", "jcy;": "\u0439", "jfr;": "\u{1D527}", "jmath;": "\u0237", "jopf;": "\u{1D55B}", "jscr;": "\u{1D4BF}", "jsercy;": "\u0458", "jukcy;": "\u0454", "kappa;": "\u03BA", "kappav;": "\u03F0", "kcedil;": "\u0137", "kcy;": "\u043A", "kfr;": "\u{1D528}", "kgreen;": "\u0138", "khcy;": "\u0445", "kjcy;": "\u045C", "kopf;": "\u{1D55C}", "kscr;": "\u{1D4C0}", "lAarr;": "\u21DA", "lArr;": "\u21D0", "lAtail;": "\u291B", "lBarr;": "\u290E", "lE;": "\u2266", "lEg;": "\u2A8B", "lHar;": "\u2962", "lacute;": "\u013A", "laemptyv;": "\u29B4", "lagran;": "\u2112", "lambda;": "\u03BB", "lang;": "\u27E8", "langd;": "\u2991", "langle;": "\u27E8", "lap;": "\u2A85", "laquo": "\xAB", "laquo;": "\xAB", "larr;": "\u2190", "larrb;": "\u21E4", "larrbfs;": "\u291F", "larrfs;": "\u291D", "larrhk;": "\u21A9", "larrlp;": "\u21AB", "larrpl;": "\u2939", "larrsim;": "\u2973", "larrtl;": "\u21A2", "lat;": "\u2AAB", "latail;": "\u2919", "late;": "\u2AAD", "lates;": "\u2AAD\uFE00", "lbarr;": "\u290C", "lbbrk;": "\u2772", "lbrace;": "{", "lbrack;": "[", "lbrke;": "\u298B", "lbrksld;": "\u298F", "lbrkslu;": "\u298D", "lcaron;": "\u013E", "lcedil;": "\u013C", "lceil;": "\u2308", "lcub;": "{", "lcy;": "\u043B", "ldca;": "\u2936", "ldquo;": "\u201C", "ldquor;": "\u201E", "ldrdhar;": "\u2967", "ldrushar;": "\u294B", "ldsh;": "\u21B2", "le;": "\u2264", "leftarrow;": "\u2190", "leftarrowtail;": "\u21A2", "leftharpoondown;": "\u21BD", "leftharpoonup;": "\u21BC", "leftleftarrows;": "\u21C7", "leftrightarrow;": "\u2194", "leftrightarrows;": "\u21C6", "leftrightharpoons;": "\u21CB", "leftrightsquigarrow;": "\u21AD", "leftthreetimes;": "\u22CB", "leg;": "\u22DA", "leq;": "\u2264", "leqq;": "\u2266", "leqslant;": "\u2A7D", "les;": "\u2A7D", "lescc;": "\u2AA8", "lesdot;": "\u2A7F", "lesdoto;": "\u2A81", "lesdotor;": "\u2A83", "lesg;": "\u22DA\uFE00", "lesges;": "\u2A93", "lessapprox;": "\u2A85", "lessdot;": "\u22D6", "lesseqgtr;": "\u22DA", "lesseqqgtr;": "\u2A8B", "lessgtr;": "\u2276", "lesssim;": "\u2272", "lfisht;": "\u297C", "lfloor;": "\u230A", "lfr;": "\u{1D529}", "lg;": "\u2276", "lgE;": "\u2A91", "lhard;": "\u21BD", "lharu;": "\u21BC", "lharul;": "\u296A", "lhblk;": "\u2584", "ljcy;": "\u0459", "ll;": "\u226A", "llarr;": "\u21C7", "llcorner;": "\u231E", "llhard;": "\u296B", "lltri;": "\u25FA", "lmidot;": "\u0140", "lmoust;": "\u23B0", "lmoustache;": "\u23B0", "lnE;": "\u2268", "lnap;": "\u2A89", "lnapprox;": "\u2A89", "lne;": "\u2A87", "lneq;": "\u2A87", "lneqq;": "\u2268", "lnsim;": "\u22E6", "loang;": "\u27EC", "loarr;": "\u21FD", "lobrk;": "\u27E6", "longleftarrow;": "\u27F5", "longleftrightarrow;": "\u27F7", "longmapsto;": "\u27FC", "longrightarrow;": "\u27F6", "looparrowleft;": "\u21AB", "looparrowright;": "\u21AC", "lopar;": "\u2985", "lopf;": "\u{1D55D}", "loplus;": "\u2A2D", "lotimes;": "\u2A34", "lowast;": "\u2217", "lowbar;": "_", "loz;": "\u25CA", "lozenge;": "\u25CA", "lozf;": "\u29EB", "lpar;": "(", "lparlt;": "\u2993", "lrarr;": "\u21C6", "lrcorner;": "\u231F", "lrhar;": "\u21CB", "lrhard;": "\u296D", "lrm;": "\u200E", "lrtri;": "\u22BF", "lsaquo;": "\u2039", "lscr;": "\u{1D4C1}", "lsh;": "\u21B0", "lsim;": "\u2272", "lsime;": "\u2A8D", "lsimg;": "\u2A8F", "lsqb;": "[", "lsquo;": "\u2018", "lsquor;": "\u201A", "lstrok;": "\u0142", "lt": "<", "lt;": "<", "ltcc;": "\u2AA6", "ltcir;": "\u2A79", "ltdot;": "\u22D6", "lthree;": "\u22CB", "ltimes;": "\u22C9", "ltlarr;": "\u2976", "ltquest;": "\u2A7B", "ltrPar;": "\u2996", "ltri;": "\u25C3", "ltrie;": "\u22B4", "ltrif;": "\u25C2", "lurdshar;": "\u294A", "luruhar;": "\u2966", "lvertneqq;": "\u2268\uFE00", "lvnE;": "\u2268\uFE00", "mDDot;": "\u223A", "macr": "\xAF", "macr;": "\xAF", "male;": "\u2642", "malt;": "\u2720", "maltese;": "\u2720", "map;": "\u21A6", "mapsto;": "\u21A6", "mapstodown;": "\u21A7", "mapstoleft;": "\u21A4", "mapstoup;": "\u21A5", "marker;": "\u25AE", "mcomma;": "\u2A29", "mcy;": "\u043C", "mdash;": "\u2014", "measuredangle;": "\u2221", "mfr;": "\u{1D52A}", "mho;": "\u2127", "micro": "\xB5", "micro;": "\xB5", "mid;": "\u2223", "midast;": "*", "midcir;": "\u2AF0", "middot": "\xB7", "middot;": "\xB7", "minus;": "\u2212", "minusb;": "\u229F", "minusd;": "\u2238", "minusdu;": "\u2A2A", "mlcp;": "\u2ADB", "mldr;": "\u2026", "mnplus;": "\u2213", "models;": "\u22A7", "mopf;": "\u{1D55E}", "mp;": "\u2213", "mscr;": "\u{1D4C2}", "mstpos;": "\u223E", "mu;": "\u03BC", "multimap;": "\u22B8", "mumap;": "\u22B8", "nGg;": "\u22D9\u0338", "nGt;": "\u226B\u20D2", "nGtv;": "\u226B\u0338", "nLeftarrow;": "\u21CD", "nLeftrightarrow;": "\u21CE", "nLl;": "\u22D8\u0338", "nLt;": "\u226A\u20D2", "nLtv;": "\u226A\u0338", "nRightarrow;": "\u21CF", "nVDash;": "\u22AF", "nVdash;": "\u22AE", "nabla;": "\u2207", "nacute;": "\u0144", "nang;": "\u2220\u20D2", "nap;": "\u2249", "napE;": "\u2A70\u0338", "napid;": "\u224B\u0338", "napos;": "\u0149", "napprox;": "\u2249", "natur;": "\u266E", "natural;": "\u266E", "naturals;": "\u2115", "nbsp": "\xA0", "nbsp;": "\xA0", "nbump;": "\u224E\u0338", "nbumpe;": "\u224F\u0338", "ncap;": "\u2A43", "ncaron;": "\u0148", "ncedil;": "\u0146", "ncong;": "\u2247", "ncongdot;": "\u2A6D\u0338", "ncup;": "\u2A42", "ncy;": "\u043D", "ndash;": "\u2013", "ne;": "\u2260", "neArr;": "\u21D7", "nearhk;": "\u2924", "nearr;": "\u2197", "nearrow;": "\u2197", "nedot;": "\u2250\u0338", "nequiv;": "\u2262", "nesear;": "\u2928", "nesim;": "\u2242\u0338", "nexist;": "\u2204", "nexists;": "\u2204", "nfr;": "\u{1D52B}", "ngE;": "\u2267\u0338", "nge;": "\u2271", "ngeq;": "\u2271", "ngeqq;": "\u2267\u0338", "ngeqslant;": "\u2A7E\u0338", "nges;": "\u2A7E\u0338", "ngsim;": "\u2275", "ngt;": "\u226F", "ngtr;": "\u226F", "nhArr;": "\u21CE", "nharr;": "\u21AE", "nhpar;": "\u2AF2", "ni;": "\u220B", "nis;": "\u22FC", "nisd;": "\u22FA", "niv;": "\u220B", "njcy;": "\u045A", "nlArr;": "\u21CD", "nlE;": "\u2266\u0338", "nlarr;": "\u219A", "nldr;": "\u2025", "nle;": "\u2270", "nleftarrow;": "\u219A", "nleftrightarrow;": "\u21AE", "nleq;": "\u2270", "nleqq;": "\u2266\u0338", "nleqslant;": "\u2A7D\u0338", "nles;": "\u2A7D\u0338", "nless;": "\u226E", "nlsim;": "\u2274", "nlt;": "\u226E", "nltri;": "\u22EA", "nltrie;": "\u22EC", "nmid;": "\u2224", "nopf;": "\u{1D55F}", "not": "\xAC", "not;": "\xAC", "notin;": "\u2209", "notinE;": "\u22F9\u0338", "notindot;": "\u22F5\u0338", "notinva;": "\u2209", "notinvb;": "\u22F7", "notinvc;": "\u22F6", "notni;": "\u220C", "notniva;": "\u220C", "notnivb;": "\u22FE", "notnivc;": "\u22FD", "npar;": "\u2226", "nparallel;": "\u2226", "nparsl;": "\u2AFD\u20E5", "npart;": "\u2202\u0338", "npolint;": "\u2A14", "npr;": "\u2280", "nprcue;": "\u22E0", "npre;": "\u2AAF\u0338", "nprec;": "\u2280", "npreceq;": "\u2AAF\u0338", "nrArr;": "\u21CF", "nrarr;": "\u219B", "nrarrc;": "\u2933\u0338", "nrarrw;": "\u219D\u0338", "nrightarrow;": "\u219B", "nrtri;": "\u22EB", "nrtrie;": "\u22ED", "nsc;": "\u2281", "nsccue;": "\u22E1", "nsce;": "\u2AB0\u0338", "nscr;": "\u{1D4C3}", "nshortmid;": "\u2224", "nshortparallel;": "\u2226", "nsim;": "\u2241", "nsime;": "\u2244", "nsimeq;": "\u2244", "nsmid;": "\u2224", "nspar;": "\u2226", "nsqsube;": "\u22E2", "nsqsupe;": "\u22E3", "nsub;": "\u2284", "nsubE;": "\u2AC5\u0338", "nsube;": "\u2288", "nsubset;": "\u2282\u20D2", "nsubseteq;": "\u2288", "nsubseteqq;": "\u2AC5\u0338", "nsucc;": "\u2281", "nsucceq;": "\u2AB0\u0338", "nsup;": "\u2285", "nsupE;": "\u2AC6\u0338", "nsupe;": "\u2289", "nsupset;": "\u2283\u20D2", "nsupseteq;": "\u2289", "nsupseteqq;": "\u2AC6\u0338", "ntgl;": "\u2279", "ntilde": "\xF1", "ntilde;": "\xF1", "ntlg;": "\u2278", "ntriangleleft;": "\u22EA", "ntrianglelefteq;": "\u22EC", "ntriangleright;": "\u22EB", "ntrianglerighteq;": "\u22ED", "nu;": "\u03BD", "num;": "#", "numero;": "\u2116", "numsp;": "\u2007", "nvDash;": "\u22AD", "nvHarr;": "\u2904", "nvap;": "\u224D\u20D2", "nvdash;": "\u22AC", "nvge;": "\u2265\u20D2", "nvgt;": ">\u20D2", "nvinfin;": "\u29DE", "nvlArr;": "\u2902", "nvle;": "\u2264\u20D2", "nvlt;": "<\u20D2", "nvltrie;": "\u22B4\u20D2", "nvrArr;": "\u2903", "nvrtrie;": "\u22B5\u20D2", "nvsim;": "\u223C\u20D2", "nwArr;": "\u21D6", "nwarhk;": "\u2923", "nwarr;": "\u2196", "nwarrow;": "\u2196", "nwnear;": "\u2927", "oS;": "\u24C8", "oacute": "\xF3", "oacute;": "\xF3", "oast;": "\u229B", "ocir;": "\u229A", "ocirc": "\xF4", "ocirc;": "\xF4", "ocy;": "\u043E", "odash;": "\u229D", "odblac;": "\u0151", "odiv;": "\u2A38", "odot;": "\u2299", "odsold;": "\u29BC", "oelig;": "\u0153", "ofcir;": "\u29BF", "ofr;": "\u{1D52C}", "ogon;": "\u02DB", "ograve": "\xF2", "ograve;": "\xF2", "ogt;": "\u29C1", "ohbar;": "\u29B5", "ohm;": "\u03A9", "oint;": "\u222E", "olarr;": "\u21BA", "olcir;": "\u29BE", "olcross;": "\u29BB", "oline;": "\u203E", "olt;": "\u29C0", "omacr;": "\u014D", "omega;": "\u03C9", "omicron;": "\u03BF", "omid;": "\u29B6", "ominus;": "\u2296", "oopf;": "\u{1D560}", "opar;": "\u29B7", "operp;": "\u29B9", "oplus;": "\u2295", "or;": "\u2228", "orarr;": "\u21BB", "ord;": "\u2A5D", "order;": "\u2134", "orderof;": "\u2134", "ordf": "\xAA", "ordf;": "\xAA", "ordm": "\xBA", "ordm;": "\xBA", "origof;": "\u22B6", "oror;": "\u2A56", "orslope;": "\u2A57", "orv;": "\u2A5B", "oscr;": "\u2134", "oslash": "\xF8", "oslash;": "\xF8", "osol;": "\u2298", "otilde": "\xF5", "otilde;": "\xF5", "otimes;": "\u2297", "otimesas;": "\u2A36", "ouml": "\xF6", "ouml;": "\xF6", "ovbar;": "\u233D", "par;": "\u2225", "para": "\xB6", "para;": "\xB6", "parallel;": "\u2225", "parsim;": "\u2AF3", "parsl;": "\u2AFD", "part;": "\u2202", "pcy;": "\u043F", "percnt;": "%", "period;": ".", "permil;": "\u2030", "perp;": "\u22A5", "pertenk;": "\u2031", "pfr;": "\u{1D52D}", "phi;": "\u03C6", "phiv;": "\u03D5", "phmmat;": "\u2133", "phone;": "\u260E", "pi;": "\u03C0", "pitchfork;": "\u22D4", "piv;": "\u03D6", "planck;": "\u210F", "planckh;": "\u210E", "plankv;": "\u210F", "plus;": "+", "plusacir;": "\u2A23", "plusb;": "\u229E", "pluscir;": "\u2A22", "plusdo;": "\u2214", "plusdu;": "\u2A25", "pluse;": "\u2A72", "plusmn": "\xB1", "plusmn;": "\xB1", "plussim;": "\u2A26", "plustwo;": "\u2A27", "pm;": "\xB1", "pointint;": "\u2A15", "popf;": "\u{1D561}", "pound": "\xA3", "pound;": "\xA3", "pr;": "\u227A", "prE;": "\u2AB3", "prap;": "\u2AB7", "prcue;": "\u227C", "pre;": "\u2AAF", "prec;": "\u227A", "precapprox;": "\u2AB7", "preccurlyeq;": "\u227C", "preceq;": "\u2AAF", "precnapprox;": "\u2AB9", "precneqq;": "\u2AB5", "precnsim;": "\u22E8", "precsim;": "\u227E", "prime;": "\u2032", "primes;": "\u2119", "prnE;": "\u2AB5", "prnap;": "\u2AB9", "prnsim;": "\u22E8", "prod;": "\u220F", "profalar;": "\u232E", "profline;": "\u2312", "profsurf;": "\u2313", "prop;": "\u221D", "propto;": "\u221D", "prsim;": "\u227E", "prurel;": "\u22B0", "pscr;": "\u{1D4C5}", "psi;": "\u03C8", "puncsp;": "\u2008", "qfr;": "\u{1D52E}", "qint;": "\u2A0C", "qopf;": "\u{1D562}", "qprime;": "\u2057", "qscr;": "\u{1D4C6}", "quaternions;": "\u210D", "quatint;": "\u2A16", "quest;": "?", "questeq;": "\u225F", "quot": '"', "quot;": '"', "rAarr;": "\u21DB", "rArr;": "\u21D2", "rAtail;": "\u291C", "rBarr;": "\u290F", "rHar;": "\u2964", "race;": "\u223D\u0331", "racute;": "\u0155", "radic;": "\u221A", "raemptyv;": "\u29B3", "rang;": "\u27E9", "rangd;": "\u2992", "range;": "\u29A5", "rangle;": "\u27E9", "raquo": "\xBB", "raquo;": "\xBB", "rarr;": "\u2192", "rarrap;": "\u2975", "rarrb;": "\u21E5", "rarrbfs;": "\u2920", "rarrc;": "\u2933", "rarrfs;": "\u291E", "rarrhk;": "\u21AA", "rarrlp;": "\u21AC", "rarrpl;": "\u2945", "rarrsim;": "\u2974", "rarrtl;": "\u21A3", "rarrw;": "\u219D", "ratail;": "\u291A", "ratio;": "\u2236", "rationals;": "\u211A", "rbarr;": "\u290D", "rbbrk;": "\u2773", "rbrace;": "}", "rbrack;": "]", "rbrke;": "\u298C", "rbrksld;": "\u298E", "rbrkslu;": "\u2990", "rcaron;": "\u0159", "rcedil;": "\u0157", "rceil;": "\u2309", "rcub;": "}", "rcy;": "\u0440", "rdca;": "\u2937", "rdldhar;": "\u2969", "rdquo;": "\u201D", "rdquor;": "\u201D", "rdsh;": "\u21B3", "real;": "\u211C", "realine;": "\u211B", "realpart;": "\u211C", "reals;": "\u211D", "rect;": "\u25AD", "reg": "\xAE", "reg;": "\xAE", "rfisht;": "\u297D", "rfloor;": "\u230B", "rfr;": "\u{1D52F}", "rhard;": "\u21C1", "rharu;": "\u21C0", "rharul;": "\u296C", "rho;": "\u03C1", "rhov;": "\u03F1", "rightarrow;": "\u2192", "rightarrowtail;": "\u21A3", "rightharpoondown;": "\u21C1", "rightharpoonup;": "\u21C0", "rightleftarrows;": "\u21C4", "rightleftharpoons;": "\u21CC", "rightrightarrows;": "\u21C9", "rightsquigarrow;": "\u219D", "rightthreetimes;": "\u22CC", "ring;": "\u02DA", "risingdotseq;": "\u2253", "rlarr;": "\u21C4", "rlhar;": "\u21CC", "rlm;": "\u200F", "rmoust;": "\u23B1", "rmoustache;": "\u23B1", "rnmid;": "\u2AEE", "roang;": "\u27ED", "roarr;": "\u21FE", "robrk;": "\u27E7", "ropar;": "\u2986", "ropf;": "\u{1D563}", "roplus;": "\u2A2E", "rotimes;": "\u2A35", "rpar;": ")", "rpargt;": "\u2994", "rppolint;": "\u2A12", "rrarr;": "\u21C9", "rsaquo;": "\u203A", "rscr;": "\u{1D4C7}", "rsh;": "\u21B1", "rsqb;": "]", "rsquo;": "\u2019", "rsquor;": "\u2019", "rthree;": "\u22CC", "rtimes;": "\u22CA", "rtri;": "\u25B9", "rtrie;": "\u22B5", "rtrif;": "\u25B8", "rtriltri;": "\u29CE", "ruluhar;": "\u2968", "rx;": "\u211E", "sacute;": "\u015B", "sbquo;": "\u201A", "sc;": "\u227B", "scE;": "\u2AB4", "scap;": "\u2AB8", "scaron;": "\u0161", "sccue;": "\u227D", "sce;": "\u2AB0", "scedil;": "\u015F", "scirc;": "\u015D", "scnE;": "\u2AB6", "scnap;": "\u2ABA", "scnsim;": "\u22E9", "scpolint;": "\u2A13", "scsim;": "\u227F", "scy;": "\u0441", "sdot;": "\u22C5", "sdotb;": "\u22A1", "sdote;": "\u2A66", "seArr;": "\u21D8", "searhk;": "\u2925", "searr;": "\u2198", "searrow;": "\u2198", "sect": "\xA7", "sect;": "\xA7", "semi;": ";", "seswar;": "\u2929", "setminus;": "\u2216", "setmn;": "\u2216", "sext;": "\u2736", "sfr;": "\u{1D530}", "sfrown;": "\u2322", "sharp;": "\u266F", "shchcy;": "\u0449", "shcy;": "\u0448", "shortmid;": "\u2223", "shortparallel;": "\u2225", "shy": "\xAD", "shy;": "\xAD", "sigma;": "\u03C3", "sigmaf;": "\u03C2", "sigmav;": "\u03C2", "sim;": "\u223C", "simdot;": "\u2A6A", "sime;": "\u2243", "simeq;": "\u2243", "simg;": "\u2A9E", "simgE;": "\u2AA0", "siml;": "\u2A9D", "simlE;": "\u2A9F", "simne;": "\u2246", "simplus;": "\u2A24", "simrarr;": "\u2972", "slarr;": "\u2190", "smallsetminus;": "\u2216", "smashp;": "\u2A33", "smeparsl;": "\u29E4", "smid;": "\u2223", "smile;": "\u2323", "smt;": "\u2AAA", "smte;": "\u2AAC", "smtes;": "\u2AAC\uFE00", "softcy;": "\u044C", "sol;": "/", "solb;": "\u29C4", "solbar;": "\u233F", "sopf;": "\u{1D564}", "spades;": "\u2660", "spadesuit;": "\u2660", "spar;": "\u2225", "sqcap;": "\u2293", "sqcaps;": "\u2293\uFE00", "sqcup;": "\u2294", "sqcups;": "\u2294\uFE00", "sqsub;": "\u228F", "sqsube;": "\u2291", "sqsubset;": "\u228F", "sqsubseteq;": "\u2291", "sqsup;": "\u2290", "sqsupe;": "\u2292", "sqsupset;": "\u2290", "sqsupseteq;": "\u2292", "squ;": "\u25A1", "square;": "\u25A1", "squarf;": "\u25AA", "squf;": "\u25AA", "srarr;": "\u2192", "sscr;": "\u{1D4C8}", "ssetmn;": "\u2216", "ssmile;": "\u2323", "sstarf;": "\u22C6", "star;": "\u2606", "starf;": "\u2605", "straightepsilon;": "\u03F5", "straightphi;": "\u03D5", "strns;": "\xAF", "sub;": "\u2282", "subE;": "\u2AC5", "subdot;": "\u2ABD", "sube;": "\u2286", "subedot;": "\u2AC3", "submult;": "\u2AC1", "subnE;": "\u2ACB", "subne;": "\u228A", "subplus;": "\u2ABF", "subrarr;": "\u2979", "subset;": "\u2282", "subseteq;": "\u2286", "subseteqq;": "\u2AC5", "subsetneq;": "\u228A", "subsetneqq;": "\u2ACB", "subsim;": "\u2AC7", "subsub;": "\u2AD5", "subsup;": "\u2AD3", "succ;": "\u227B", "succapprox;": "\u2AB8", "succcurlyeq;": "\u227D", "succeq;": "\u2AB0", "succnapprox;": "\u2ABA", "succneqq;": "\u2AB6", "succnsim;": "\u22E9", "succsim;": "\u227F", "sum;": "\u2211", "sung;": "\u266A", "sup1": "\xB9", "sup1;": "\xB9", "sup2": "\xB2", "sup2;": "\xB2", "sup3": "\xB3", "sup3;": "\xB3", "sup;": "\u2283", "supE;": "\u2AC6", "supdot;": "\u2ABE", "supdsub;": "\u2AD8", "supe;": "\u2287", "supedot;": "\u2AC4", "suphsol;": "\u27C9", "suphsub;": "\u2AD7", "suplarr;": "\u297B", "supmult;": "\u2AC2", "supnE;": "\u2ACC", "supne;": "\u228B", "supplus;": "\u2AC0", "supset;": "\u2283", "supseteq;": "\u2287", "supseteqq;": "\u2AC6", "supsetneq;": "\u228B", "supsetneqq;": "\u2ACC", "supsim;": "\u2AC8", "supsub;": "\u2AD4", "supsup;": "\u2AD6", "swArr;": "\u21D9", "swarhk;": "\u2926", "swarr;": "\u2199", "swarrow;": "\u2199", "swnwar;": "\u292A", "szlig": "\xDF", "szlig;": "\xDF", "target;": "\u2316", "tau;": "\u03C4", "tbrk;": "\u23B4", "tcaron;": "\u0165", "tcedil;": "\u0163", "tcy;": "\u0442", "tdot;": "\u20DB", "telrec;": "\u2315", "tfr;": "\u{1D531}", "there4;": "\u2234", "therefore;": "\u2234", "theta;": "\u03B8", "thetasym;": "\u03D1", "thetav;": "\u03D1", "thickapprox;": "\u2248", "thicksim;": "\u223C", "thinsp;": "\u2009", "thkap;": "\u2248", "thksim;": "\u223C", "thorn": "\xFE", "thorn;": "\xFE", "tilde;": "\u02DC", "times": "\xD7", "times;": "\xD7", "timesb;": "\u22A0", "timesbar;": "\u2A31", "timesd;": "\u2A30", "tint;": "\u222D", "toea;": "\u2928", "top;": "\u22A4", "topbot;": "\u2336", "topcir;": "\u2AF1", "topf;": "\u{1D565}", "topfork;": "\u2ADA", "tosa;": "\u2929", "tprime;": "\u2034", "trade;": "\u2122", "triangle;": "\u25B5", "triangledown;": "\u25BF", "triangleleft;": "\u25C3", "trianglelefteq;": "\u22B4", "triangleq;": "\u225C", "triangleright;": "\u25B9", "trianglerighteq;": "\u22B5", "tridot;": "\u25EC", "trie;": "\u225C", "triminus;": "\u2A3A", "triplus;": "\u2A39", "trisb;": "\u29CD", "tritime;": "\u2A3B", "trpezium;": "\u23E2", "tscr;": "\u{1D4C9}", "tscy;": "\u0446", "tshcy;": "\u045B", "tstrok;": "\u0167", "twixt;": "\u226C", "twoheadleftarrow;": "\u219E", "twoheadrightarrow;": "\u21A0", "uArr;": "\u21D1", "uHar;": "\u2963", "uacute": "\xFA", "uacute;": "\xFA", "uarr;": "\u2191", "ubrcy;": "\u045E", "ubreve;": "\u016D", "ucirc": "\xFB", "ucirc;": "\xFB", "ucy;": "\u0443", "udarr;": "\u21C5", "udblac;": "\u0171", "udhar;": "\u296E", "ufisht;": "\u297E", "ufr;": "\u{1D532}", "ugrave": "\xF9", "ugrave;": "\xF9", "uharl;": "\u21BF", "uharr;": "\u21BE", "uhblk;": "\u2580", "ulcorn;": "\u231C", "ulcorner;": "\u231C", "ulcrop;": "\u230F", "ultri;": "\u25F8", "umacr;": "\u016B", "uml": "\xA8", "uml;": "\xA8", "uogon;": "\u0173", "uopf;": "\u{1D566}", "uparrow;": "\u2191", "updownarrow;": "\u2195", "upharpoonleft;": "\u21BF", "upharpoonright;": "\u21BE", "uplus;": "\u228E", "upsi;": "\u03C5", "upsih;": "\u03D2", "upsilon;": "\u03C5", "upuparrows;": "\u21C8", "urcorn;": "\u231D", "urcorner;": "\u231D", "urcrop;": "\u230E", "uring;": "\u016F", "urtri;": "\u25F9", "uscr;": "\u{1D4CA}", "utdot;": "\u22F0", "utilde;": "\u0169", "utri;": "\u25B5", "utrif;": "\u25B4", "uuarr;": "\u21C8", "uuml": "\xFC", "uuml;": "\xFC", "uwangle;": "\u29A7", "vArr;": "\u21D5", "vBar;": "\u2AE8", "vBarv;": "\u2AE9", "vDash;": "\u22A8", "vangrt;": "\u299C", "varepsilon;": "\u03F5", "varkappa;": "\u03F0", "varnothing;": "\u2205", "varphi;": "\u03D5", "varpi;": "\u03D6", "varpropto;": "\u221D", "varr;": "\u2195", "varrho;": "\u03F1", "varsigma;": "\u03C2", "varsubsetneq;": "\u228A\uFE00", "varsubsetneqq;": "\u2ACB\uFE00", "varsupsetneq;": "\u228B\uFE00", "varsupsetneqq;": "\u2ACC\uFE00", "vartheta;": "\u03D1", "vartriangleleft;": "\u22B2", "vartriangleright;": "\u22B3", "vcy;": "\u0432", "vdash;": "\u22A2", "vee;": "\u2228", "veebar;": "\u22BB", "veeeq;": "\u225A", "vellip;": "\u22EE", "verbar;": "|", "vert;": "|", "vfr;": "\u{1D533}", "vltri;": "\u22B2", "vnsub;": "\u2282\u20D2", "vnsup;": "\u2283\u20D2", "vopf;": "\u{1D567}", "vprop;": "\u221D", "vrtri;": "\u22B3", "vscr;": "\u{1D4CB}", "vsubnE;": "\u2ACB\uFE00", "vsubne;": "\u228A\uFE00", "vsupnE;": "\u2ACC\uFE00", "vsupne;": "\u228B\uFE00", "vzigzag;": "\u299A", "wcirc;": "\u0175", "wedbar;": "\u2A5F", "wedge;": "\u2227", "wedgeq;": "\u2259", "weierp;": "\u2118", "wfr;": "\u{1D534}", "wopf;": "\u{1D568}", "wp;": "\u2118", "wr;": "\u2240", "wreath;": "\u2240", "wscr;": "\u{1D4CC}", "xcap;": "\u22C2", "xcirc;": "\u25EF", "xcup;": "\u22C3", "xdtri;": "\u25BD", "xfr;": "\u{1D535}", "xhArr;": "\u27FA", "xharr;": "\u27F7", "xi;": "\u03BE", "xlArr;": "\u27F8", "xlarr;": "\u27F5", "xmap;": "\u27FC", "xnis;": "\u22FB", "xodot;": "\u2A00", "xopf;": "\u{1D569}", "xoplus;": "\u2A01", "xotime;": "\u2A02", "xrArr;": "\u27F9", "xrarr;": "\u27F6", "xscr;": "\u{1D4CD}", "xsqcup;": "\u2A06", "xuplus;": "\u2A04", "xutri;": "\u25B3", "xvee;": "\u22C1", "xwedge;": "\u22C0", "yacute": "\xFD", "yacute;": "\xFD", "yacy;": "\u044F", "ycirc;": "\u0177", "ycy;": "\u044B", "yen": "\xA5", "yen;": "\xA5", "yfr;": "\u{1D536}", "yicy;": "\u0457", "yopf;": "\u{1D56A}", "yscr;": "\u{1D4CE}", "yucy;": "\u044E", "yuml": "\xFF", "yuml;": "\xFF", "zacute;": "\u017A", "zcaron;": "\u017E", "zcy;": "\u0437", "zdot;": "\u017C", "zeetrf;": "\u2128", "zeta;": "\u03B6", "zfr;": "\u{1D537}", "zhcy;": "\u0436", "zigrarr;": "\u21DD", "zopf;": "\u{1D56B}", "zscr;": "\u{1D4CF}", "zwj;": "\u200D", "zwnj;": "\u200C" };

  // src/entities.js
  var NUMERIC_REFERENCE_REPLACEMENTS = {
    128: 8364,
    129: 129,
    130: 8218,
    131: 402,
    132: 8222,
    133: 8230,
    134: 8224,
    135: 8225,
    136: 710,
    137: 8240,
    138: 352,
    139: 8249,
    140: 338,
    141: 141,
    142: 381,
    143: 143,
    144: 144,
    145: 8216,
    146: 8217,
    147: 8220,
    148: 8221,
    149: 8226,
    150: 8211,
    151: 8212,
    152: 732,
    153: 8482,
    154: 353,
    155: 8250,
    156: 339,
    157: 157,
    158: 382,
    159: 376
  };
  var MAX_REFERENCE_LENGTH = 32;
  function resolveNumericReference(codePoint) {
    if (codePoint === 0 || codePoint > 1114111) return "\uFFFD";
    if (codePoint >= 55296 && codePoint <= 57343) return "\uFFFD";
    const replacement = NUMERIC_REFERENCE_REPLACEMENTS[codePoint];
    if (replacement !== void 0) return String.fromCodePoint(replacement);
    return String.fromCodePoint(codePoint);
  }
  function decodeHtmlEntities(value) {
    const source = String(value ?? "");
    if (!source.includes("&")) return source;
    let output = "";
    let index = 0;
    while (index < source.length) {
      const character = source[index];
      if (character === "\0") {
        index += 1;
        continue;
      }
      if (character !== "&") {
        output += character;
        index += 1;
        continue;
      }
      const rest = source.slice(index + 1, index + 1 + MAX_REFERENCE_LENGTH + 10);
      const numeric = /^#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?/.exec(source.slice(index + 1));
      if (numeric) {
        const digits = (numeric[1] ?? numeric[2]).replace(/^0+/, "") || "0";
        const codePoint = digits.length > 8 ? 1114112 : parseInt(digits, numeric[1] ? 16 : 10);
        output += resolveNumericReference(codePoint);
        index += 1 + numeric[0].length;
        continue;
      }
      let matched = null;
      const limit = Math.min(MAX_REFERENCE_LENGTH, rest.length);
      for (let length = limit; length >= 1; length -= 1) {
        const candidate = rest.slice(0, length);
        if (Object.prototype.hasOwnProperty.call(NAMED_CHARACTER_REFERENCES, candidate)) {
          matched = candidate;
          break;
        }
      }
      if (matched !== null) {
        output += NAMED_CHARACTER_REFERENCES[matched];
        index += 1 + matched.length;
        continue;
      }
      output += "&";
      index += 1;
    }
    return output.replace(/\r\n?/g, "\n");
  }

  // src/utils.js
  function escapeHtml(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }
  function getSafeHttpUrl(value) {
    const raw = decodeHtmlEntities(value);
    if (/[\u0000-\u001F\u007F]/.test(raw) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw))
      return "";
    try {
      const parsed = new URL(raw);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password)
        return "";
      return parsed.href;
    } catch (_) {
      return "";
    }
  }
  function getSafeLinkUrl(value) {
    const raw = decodeHtmlEntities(value);
    if (/[\u0000-\u001F\u007F]/.test(raw) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(raw))
      return "";
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || url.username || url.password) return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }

  // src/tags.js
  var BRACKET_TAG_NAMES = ["color", "size", "rotate", "x", "y", "ruby", "tip"];
  function resolveBracketTagName(abbreviation) {
    const prefix = String(abbreviation || "").toLowerCase();
    if (!prefix) return null;
    const matches = BRACKET_TAG_NAMES.filter((name) => name.startsWith(prefix));
    return matches.length === 1 ? matches[0] : null;
  }
  function isBracketCloseTagFor(closeName, tagName) {
    if (!closeName) return true;
    return resolveBracketTagName(closeName) === tagName;
  }
  var STANDALONE_TAG_NAMES = ["attach"];
  function resolveStandaloneTagName(abbreviation) {
    const prefix = String(abbreviation || "").toLowerCase();
    if (!prefix) return null;
    const matches = STANDALONE_TAG_NAMES.filter((name) => name.startsWith(prefix));
    return matches.length === 1 ? matches[0] : null;
  }
  var ATTACH_ID_MAX_LENGTH = 32;
  var ATTACH_ELEMENT_SOURCE = `\\[([a-z]{1,6})=([^\\]\\s]{1,${ATTACH_ID_MAX_LENGTH}}?)(?:\\s*\\/)?\\]`;
  var ATTACH_ELEMENT_PATTERN = new RegExp(`^${ATTACH_ELEMENT_SOURCE}`);
  var ATTACH_ELEMENT_REGEX = new RegExp(ATTACH_ELEMENT_SOURCE, "g");
  function createAttachElementRegex() {
    return new RegExp(ATTACH_ELEMENT_SOURCE, "g");
  }
  function matchAttachElementAt(source) {
    return ATTACH_ELEMENT_PATTERN.exec(source);
  }
  function findAttachReferences(content) {
    const source = String(content || "").replace(/```[\s\S]*?(?:```|$)/g, "").replace(/`[^`\r\n]{1,500}`/g, "");
    const ids = [];
    const seen = /* @__PURE__ */ new Set();
    for (const match of source.matchAll(ATTACH_ELEMENT_REGEX)) {
      if (resolveStandaloneTagName(match[1]) !== "attach") continue;
      let slashes = 0;
      for (let i = match.index - 1; i >= 0 && source[i] === "\\"; i -= 1) slashes += 1;
      if (slashes % 2 === 1) continue;
      if (!seen.has(match[2])) {
        seen.add(match[2]);
        ids.push(match[2]);
      }
    }
    return ids;
  }

  // src/decorations.js
  var NAMED_COLORS = /* @__PURE__ */ new Set([
    "black",
    "white",
    "red",
    "green",
    "blue",
    "yellow",
    "orange",
    "purple",
    "pink",
    "gray",
    "grey",
    "brown",
    "cyan",
    "magenta",
    "lime",
    "navy",
    "teal",
    "silver",
    "maroon",
    "olive",
    "aqua",
    "fuchsia"
  ]);
  var DECORATION_NAMES = ["color", "size", "rotate", "x", "y"];
  function resolveDecorationName(abbreviation) {
    const resolved = resolveBracketTagName(abbreviation);
    return resolved && DECORATION_NAMES.includes(resolved) ? resolved : null;
  }
  function parseDecorationValue(name, rawValue) {
    const value = String(rawValue || "").trim().toLowerCase();
    if (name === "color") {
      if (/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value)) return value;
      return NAMED_COLORS.has(value) ? value : null;
    }
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    const normalized = Math.round(number * 1e3) / 1e3;
    return Object.is(normalized, -0) ? 0 : normalized;
  }
  var ESCAPABLE_CHARS = /* @__PURE__ */ new Set(["\\", "`", "*", "_", "[", "]", "{", "}", "(", ")", "#", "+", "-", ".", "!", "~", "^", "=", "|", ">", "/"]);
  function unescapeDecorationEscapes(value) {
    let output = "";
    for (let index = 0; index < value.length; index += 1) {
      const character = value[index];
      const nextCharacter = value[index + 1];
      if (character === "\\" && ESCAPABLE_CHARS.has(nextCharacter)) {
        output += nextCharacter;
        index += 1;
        continue;
      }
      output += character;
    }
    return output;
  }
  function isEscapedDecorationStart(value, index) {
    let slashCount = 0;
    for (let position = index - 1; position >= 0; position -= 1) {
      if (value[position] !== "\\") break;
      slashCount += 1;
    }
    return slashCount % 2 === 1;
  }
  var DECORATION_DIRECTIVE_PATTERN = /\[(?:\/([a-z]{0,6})|([a-z]{1,6})=([^\]\r\n]{1,32}))\]/gi;
  var WIDE_CHARACTER_PATTERN = /[\u1100-\u115F\u2329\u232A\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4C6\uA960-\uA97C\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE52\uFE54-\uFE66\uFE68-\uFE6B\uFF00-\uFF60\uFFE0-\uFFE6\u{16FE0}-\u{16FE4}\u{17000}-\u{1884F}\u{18B00}-\u{18CD5}\u{1B000}-\u{1B152}\u{1B164}-\u{1B167}\u{1B170}-\u{1B2FB}\u{1F004}\u{1F0CF}\u{1F18E}\u{1F191}-\u{1F19A}\u{1F200}-\u{1F202}\u{1F210}-\u{1F23B}\u{1F240}-\u{1F248}\u{1F250}-\u{1F251}\u{1F260}-\u{1F265}\u{1F300}-\u{1F320}\u{1F32D}-\u{1F335}\u{1F337}-\u{1F37C}\u{1F37E}-\u{1F393}\u{1F3A0}-\u{1F3CA}\u{1F3CF}-\u{1F3D3}\u{1F3E0}-\u{1F3F0}\u{1F3F4}\u{1F3F8}-\u{1F43E}\u{1F440}\u{1F442}-\u{1F4FC}\u{1F4FF}-\u{1F53D}\u{1F54B}-\u{1F54E}\u{1F550}-\u{1F567}\u{1F57A}\u{1F595}-\u{1F596}\u{1F5A4}\u{1F5FB}-\u{1F64F}\u{1F680}-\u{1F6C5}\u{1F6CC}\u{1F6D0}-\u{1F6D2}\u{1F6D5}-\u{1F6D7}\u{1F6DC}-\u{1F6DF}\u{1F6EB}-\u{1F6EC}\u{1F6F4}-\u{1F6FC}\u{1F7E0}-\u{1F7EB}\u{1F7F0}\u{1F900}-\u{1FAFF}\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B820}-\u{2CEAF}\u{2CEB0}-\u{2EBE0}\u{2EBF0}-\u{2F73F}\u{2F800}-\u{2FA1F}\u{30000}-\u{3134F}\u{31350}-\u{323AF}]/u;
  function containsWideCharacter(text) {
    return WIDE_CHARACTER_PATTERN.test(text);
  }

  // src/emoji.js
  var MAYBE_EMOJI_REGEX = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/u;
  function convertEmoji(str, setting = "twemoji") {
    if (!str || typeof str !== "string") return "";
    switch (setting) {
      case "twemoji": {
        if (typeof globalThis.twemoji === "undefined") return str;
        if (!MAYBE_EMOJI_REGEX.test(str)) return str;
        try {
          return globalThis.twemoji.parse(str, {
            callback: (icon) => `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${icon}.svg`
          });
        } catch (_) {
          return str;
        }
      }
      case "emojione": {
        if (typeof globalThis.emojione === "undefined") return str;
        if (!MAYBE_EMOJI_REGEX.test(str) && !/:[a-zA-Z0-9_+]+:/.test(str)) return str;
        try {
          return globalThis.emojione.toImage(str);
        } catch (_) {
          return str;
        }
      }
      default:
        return str;
    }
  }
  function createCustomEmojiMarkup(emojiId, { baseUrl = "", editorSyntax = false } = {}) {
    const image = `<img src="${baseUrl}${encodeURIComponent(emojiId)}.svg" alt="_${emojiId}_" data-emoji-id="${emojiId}" style="height: 1.2em; vertical-align: -0.2em; margin: 0 0.05em;" class="nyaitter-emoji">`;
    if (!editorSyntax) return image;
    return `<span class="markdown-editor-emoji" data-emoji-id="${emojiId}" contenteditable="false">${image}</span>`;
  }
  function replaceCustomEmojis(value, { customEmojiSet, baseUrl = "", editorSyntax = false } = {}) {
    if (!customEmojiSet || customEmojiSet.size === 0) return value;
    if (!value.includes("_")) return value;
    let output = "";
    let cursor = 0;
    while (cursor < value.length) {
      const open = value.indexOf("_", cursor);
      if (open === -1) {
        output += value.slice(cursor);
        break;
      }
      output += value.slice(cursor, open);
      let matchedId = null;
      let matchedEnd = -1;
      const maximumEnd = Math.min(value.length - 1, open + 81);
      for (let end = maximumEnd; end > open + 1; end -= 1) {
        if (value[end] !== "_") continue;
        const emojiId = value.slice(open + 1, end);
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(emojiId)) continue;
        if (!customEmojiSet.has(emojiId)) continue;
        matchedId = emojiId;
        matchedEnd = end;
        break;
      }
      if (matchedId !== null) {
        output += createCustomEmojiMarkup(matchedId, { baseUrl, editorSyntax });
        cursor = matchedEnd + 1;
        continue;
      }
      output += "_";
      cursor = open + 1;
    }
    return output;
  }

  // src/codeLanguage.js
  var LANGUAGE_DISPLAY = {
    javascript: "JavaScript",
    typescript: "TypeScript",
    python: "Python",
    rust: "Rust",
    go: "Go",
    java: "Java",
    c: "C",
    cpp: "C++",
    csharp: "C#",
    ruby: "Ruby",
    php: "PHP",
    html: "HTML",
    css: "CSS",
    json: "JSON",
    yaml: "YAML",
    sql: "SQL",
    shell: "Shell",
    markdown: "Markdown",
    text: "Text"
  };
  var LANGUAGE_ALIASES = {
    js: "javascript",
    jsx: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    node: "javascript",
    ts: "typescript",
    tsx: "typescript",
    py: "python",
    python3: "python",
    rb: "ruby",
    rs: "rust",
    golang: "go",
    sh: "shell",
    bash: "shell",
    zsh: "shell",
    console: "shell",
    shellscript: "shell",
    yml: "yaml",
    md: "markdown",
    markdown: "markdown",
    h: "c",
    hpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    "c++": "cpp",
    cplusplus: "cpp",
    cs: "csharp",
    "c#": "csharp",
    html5: "html",
    json5: "json",
    jsonc: "json",
    mysql: "sql",
    postgres: "sql",
    postgresql: "sql",
    sqlserver: "sql",
    text: "text",
    txt: "text",
    plain: "text"
  };
  function normalizeCodeLanguage(raw) {
    const token = String(raw || "").trim().split(/\s+/)[0] || "";
    const cleaned = token.replace(/^\.+/, "").toLowerCase();
    if (!cleaned) return { id: "text", name: LANGUAGE_DISPLAY.text };
    const id = LANGUAGE_ALIASES[cleaned] || (LANGUAGE_DISPLAY[cleaned] ? cleaned : null);
    if (id) return { id, name: LANGUAGE_DISPLAY[id] };
    if (/^[a-z0-9+#-]{1,24}$/.test(cleaned)) {
      return { id: cleaned, name: token.slice(0, 24) };
    }
    return { id: "text", name: LANGUAGE_DISPLAY.text };
  }
  function countMatches(code, pattern) {
    const matches = code.match(pattern);
    return matches ? matches.length : 0;
  }
  var LANGUAGE_RULES = {
    javascript: [
      [/\b(const|let|var)\s+[\w${\[]/g, 4],
      [/\bfunction\s+\w*\s*\(/g, 5],
      [/=>/g, 4],
      [/\b(console\.(log|warn|error|info)|document\.|window\.|addEventListener|querySelector|getElementById)\b/g, 5],
      [/\b(import|export)\s+[\w*{]/g, 4],
      [/\brequire\s*\(['"]/g, 5],
      [/\b(await|async)\b/g, 3],
      [/\b(new\s+Promise|Promise\.|setTimeout|setInterval)\b/g, 4],
      [/===|!==/g, 3],
      [/`[^`]*\$\{[^}]+\}[^`]*`/g, 4],
      [/\b(JSON\.|Object\.|Array\.|Math\.)/g, 3],
      [/\bclass\s+\w+\s*(extends\s+\w+)?\s*\{/g, 3],
      [/\b(return|throw|new)\b/g, 1]
    ],
    typescript: [
      [/\binterface\s+\w+/g, 8],
      [/\btype\s+\w+\s*=/g, 7],
      [/:\s*(string|number|boolean|void|any|unknown|never|string\[\]|number\[\])\b/g, 5],
      [/\bimplements\s+\w+/g, 6],
      [/\b(public|private|protected|readonly)\s+\w+\s*[:(=]/g, 4],
      [/\benum\s+\w+\s*\{/g, 6],
      [/\bas\s+(const|\w+)/g, 3],
      [/:\s*(Record|Array|Promise)<[^>]+>/g, 5],
      [/\)\s*:\s*(Promise<|\w+(\[\])?)\s*=>/g, 4]
    ],
    python: [
      [/^def\s+\w+\s*\(/gm, 6],
      [/^class\s+\w+(\(.*\))?:/gm, 5],
      [/^import\s+[\w.]+/gm, 5],
      [/^from\s+[\w.]+\s+import\s+/gm, 6],
      [/\bprint\s*\(/g, 4],
      [/\bif\s+__name__\s*==\s*['"]__main__['"]/g, 8],
      [/\bself\./g, 4],
      [/\b(None|True|False)\b/g, 2],
      [/\belif\b/g, 4],
      [/\blambda\b/g, 4],
      [/\bwith\s+\w+.*:/g, 3],
      [/\b(async def|await)\b/g, 4],
      [/\bfor\s+\w+\s+in\s+\w+\s*:/g, 4],
      [/\braise\s+\w+/g, 3],
      [/:\s*$/gm, 1]
    ],
    rust: [
      [/\bfn\s+\w+\s*\(/g, 7],
      [/\blet\s+(mut\s+)?\w+\s*(:[^=]+)?=/g, 4],
      [/\bimpl\s+\w+/g, 6],
      [/\bstruct\s+\w+\s*\{/g, 6],
      [/\benum\s+\w+\s*\{/g, 5],
      [/\bmatch\s+\w+\s*\{/g, 6],
      [/->\s*[\w&<>]+/g, 4],
      [/::\w+/g, 3],
      [/\bprintln!\s*\(/g, 6],
      [/\buse\s+[\w:]+;/g, 5],
      [/\bpub\s+(fn|struct|enum|impl|mod|use|const)\b/g, 4],
      [/&str\b/g, 4],
      [/\b(Some|None|Ok|Err)\s*\(/g, 3],
      [/#\[derive\(/g, 7]
    ],
    go: [
      [/^package\s+\w+/gm, 10],
      [/\bfunc\s+main\s*\(/g, 8],
      [/\bfunc\s+\w+\s*\(/g, 6],
      [/:=/g, 4],
      [/\bfmt\.\w+/g, 6],
      [/\bimport\s*\(/g, 5],
      [/\bgo\s+\w+\(/g, 4],
      [/\bdefer\s+\w/g, 5],
      [/\bchan\s+\w/g, 5],
      [/\bif\s+err\s*!=\s*nil/g, 7]
    ],
    java: [
      [/\bpublic\s+static\s+void\s+main/g, 10],
      [/\bSystem\.out\.println/g, 8],
      [/\bimport\s+java\./g, 7],
      [/\bpublic\s+(class|interface|enum)\s+\w+/g, 6],
      [/\bprivate\s+\w+\s+\w+\s*;/g, 4],
      [/@Override/g, 6],
      [/\bnew\s+[A-Z]\w+\s*\(/g, 3],
      [/\bString\s+\w+\s*=/g, 3],
      [/\bvoid\s+\w+\s*\(/g, 3]
    ],
    c: [
      [/#include\s*<[\w./]+>/g, 6],
      [/\bint\s+main\s*\(/g, 8],
      [/\bprintf\s*\(/g, 6],
      [/\bmalloc\s*\(/g, 6],
      [/\b(void|int|char|long|short|unsigned|float|double)\s+\*?\s*\w+\s*\(/g, 3],
      [/#define\s+\w+/g, 5],
      [/\breturn\s+0\s*;/g, 3]
    ],
    cpp: [
      [/std::/g, 6],
      [/\bcout\s*<</g, 7],
      [/\bcin\s*>>/g, 6],
      [/\bnamespace\s+\w+/g, 7],
      [/\btemplate\s*</g, 7],
      [/\bclass\s+\w+\s*(:\s*(public|private))?\s*\{/g, 4],
      [/\bvirtual\s+\w/g, 5],
      [/\bnullptr\b/g, 4],
      [/#include\s*<(iostream|vector|string|map|algorithm|memory)>/g, 7]
    ],
    csharp: [
      [/\busing\s+System\b/g, 7],
      [/\bConsole\.WriteLine/g, 8],
      [/\bnamespace\s+[\w.]+/g, 5],
      [/\bpublic\s+class\s+\w+/g, 5],
      [/\bstring\s+\w+\s*=/g, 3],
      [/\bvar\s+\w+\s*=/g, 3],
      [/\bget\s*;\s*set\s*;/g, 6],
      [/\bList<\w+>/g, 5],
      [/\bTask<\w+>/g, 4]
    ],
    ruby: [
      [/^def\s+\w+/gm, 5],
      [/^end\s*$/gm, 2],
      [/\bputs\s/g, 5],
      [/\brequire\s+['"]/g, 5],
      [/\.each\s*(do|\{)/g, 5],
      [/\bdo\s*\|[^|]*\|/g, 5],
      [/\battr_(accessor|reader|writer)\b/g, 6],
      [/\belsif\b/g, 5],
      [/\bnil\b/g, 2],
      [/#\{[^}]+\}/g, 4],
      [/\bclass\s+\w+\s*<\s*\w+/g, 5]
    ],
    php: [
      [/<\?php/g, 12],
      [/\$\w+\s*=/g, 4],
      [/\becho\s+/g, 5],
      [/->\w+/g, 3],
      [/\bfunction\s+\w+\s*\(/g, 3],
      [/\bforeach\s*\(/g, 5],
      [/\bnamespace\s+[\w\\]+;/g, 5],
      [/array\s*\(/g, 3]
    ],
    html: [
      [/<!DOCTYPE/i, 10],
      [/<html[\s>]/i, 10],
      [/<(head|body)[\s>]/i, 8],
      [/<\/(div|span|p|ul|li|ol|table|section|article|header|footer|nav|main|form|button|a|h[1-6])>/g, 4],
      [/<(div|span|p|ul|li|ol|table|section|article|header|footer|nav|main|form|button|a|h[1-6])(\s[^>]*)?>/g, 3],
      [/<(img|input|br|hr|link|meta)(\s[^>]*)?\/?>/g, 3]
    ],
    css: [
      [/[\w.#:\-\[\]]+\s*\{[^}]{0,400}:\s*[^;}]+;/g, 5],
      [/@(media|import|keyframes|font-face)\b/g, 6],
      [/:\s*(hover|focus|active|before|after)\b/g, 3],
      [/\b(color|background|margin|padding|display|font-size|border|position|flex|grid)\s*:/g, 3],
      [/!important/g, 5]
    ],
    yaml: [
      [/^[\w.-]+\s*:\s+[^\s#]/gm, 3],
      [/^---\s*$/gm, 5],
      [/^-\s+\S/gm, 2],
      [/^[\w.-]+\s*:\s*$/gm, 2]
    ],
    sql: [
      [/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|ALTER TABLE|DROP TABLE|TRUNCATE)\b/i, 6],
      [/\b(FROM|WHERE|JOIN|LEFT JOIN|INNER JOIN|GROUP BY|ORDER BY|HAVING|LIMIT|VALUES|SET)\b/gi, 3]
    ],
    shell: [
      [/^#!.*\b(bash|sh|zsh)\b/m, 12],
      [/\becho\s+["']/g, 4],
      [/\b(if|then|fi|elif|for|while|do|done|case|esac)\b/g, 3],
      [/\$\{?\w+\}?/g, 2],
      [/\|\s*(grep|awk|sed|cut|sort|uniq|head|tail|xargs)\b/g, 4],
      [/^\s*(export|alias|source)\s+\w+/gm, 4],
      [/`[^`]+`|\$\([^)]+\)/g, 3]
    ],
    markdown: [
      [/^#{1,6}\s+\S/gm, 4],
      [/\[.+\]\(https?:\/\//g, 4],
      [/^>\s+\S/gm, 3],
      [/^\s*[-*+]\s+\S/gm, 2],
      [/^\|.+\|$/gm, 3],
      [/^```/gm, 5],
      [/^\d+\.\s+\S/gm, 2]
    ]
  };
  function scoreLanguage(code, language) {
    const rules = LANGUAGE_RULES[language] || [];
    let score = 0;
    for (const [pattern, weight] of rules) {
      const count = countMatches(code, pattern);
      if (count > 0) score += weight * Math.min(count, 3);
    }
    return score;
  }
  function detectCodeLanguage(code) {
    const source = String(code || "");
    const trimmed = source.trim();
    if (!trimmed) return { id: "text", name: LANGUAGE_DISPLAY.text, score: 0 };
    if (/^[{[]/.test(trimmed)) {
      try {
        JSON.parse(trimmed);
        return { id: "json", name: LANGUAGE_DISPLAY.json, score: 100 };
      } catch (_) {
      }
    }
    const scores = {};
    for (const language of Object.keys(LANGUAGE_RULES)) {
      scores[language] = scoreLanguage(source, language);
    }
    if (scores.typescript >= 6 && scores.typescript >= scores.javascript) {
      return { id: "typescript", name: LANGUAGE_DISPLAY.typescript, score: scores.typescript };
    }
    if (scores.cpp >= 6 && scores.cpp >= scores.c) {
      return { id: "cpp", name: LANGUAGE_DISPLAY.cpp, score: scores.cpp };
    }
    let best = "text";
    let bestScore = 0;
    for (const language of Object.keys(scores)) {
      if (scores[language] > bestScore) {
        best = language;
        bestScore = scores[language];
      }
    }
    if (best === "markdown" && bestScore < 8) {
      best = "text";
      bestScore = 0;
    }
    if (bestScore < 6) return { id: "text", name: LANGUAGE_DISPLAY.text, score: bestScore };
    return { id: best, name: LANGUAGE_DISPLAY[best] || best, score: bestScore };
  }

  // src/tipLayer.js
  var tipLayerElement = null;
  var tipLayerAnchor = null;
  var tipLayerSticky = false;
  var tipLayerListenersReady = false;
  function tipPageZoom() {
    const root = document.documentElement;
    const width = root?.offsetWidth || 0;
    return width > 0 ? root.getBoundingClientRect().width / width : 1;
  }
  function hideTipLayer() {
    tipLayerAnchor = null;
    tipLayerSticky = false;
    if (tipLayerElement) tipLayerElement.classList.remove("is-visible");
  }
  function showTipLayer(anchor, sticky = false) {
    const bubble = anchor.querySelector(".markdown-tip-bubble, .nyarkdown-tip-bubble");
    const text = bubble?.textContent || "";
    if (!text) return;
    ensureTipLayer();
    if (!tipLayerElement) return;
    tipLayerAnchor = anchor;
    tipLayerSticky = sticky;
    tipLayerElement.textContent = text;
    tipLayerElement.classList.add("is-visible");
    const zoom = tipPageZoom();
    const rect = anchor.getBoundingClientRect();
    const layerWidth = tipLayerElement.offsetWidth * zoom;
    const layerHeight = tipLayerElement.offsetHeight * zoom;
    let left = rect.left + rect.width / 2 - layerWidth / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - layerWidth - 8));
    let top = rect.top - layerHeight - 6;
    if (top < 8) top = rect.bottom + 6;
    tipLayerElement.style.left = `${left / zoom}px`;
    tipLayerElement.style.top = `${top / zoom}px`;
  }
  function findTipAnchor(target) {
    return target instanceof Element ? target.closest(".markdown-tip, .nyarkdown-tip") : null;
  }
  function ensureTipLayer() {
    if (typeof document === "undefined") return;
    if (!tipLayerElement) {
      tipLayerElement = document.createElement("div");
      tipLayerElement.className = "markdown-tip-layer";
      document.body.appendChild(tipLayerElement);
    }
    if (tipLayerListenersReady) return;
    tipLayerListenersReady = true;
    document.addEventListener("mouseover", (event) => {
      const anchor = findTipAnchor(event.target);
      if (anchor) {
        if (anchor !== tipLayerAnchor) showTipLayer(anchor);
      } else if (!tipLayerSticky && tipLayerAnchor && !tipLayerAnchor.contains(event.relatedTarget)) {
        hideTipLayer();
      }
    });
    document.addEventListener("mouseout", (event) => {
      if (tipLayerSticky) return;
      if (tipLayerAnchor && tipLayerAnchor.contains(event.target) && !tipLayerAnchor.contains(event.relatedTarget)) {
        hideTipLayer();
      }
    });
    document.addEventListener("focusin", (event) => {
      const anchor = findTipAnchor(event.target);
      if (anchor) showTipLayer(anchor);
    });
    document.addEventListener("focusout", (event) => {
      if (tipLayerAnchor && !tipLayerAnchor.contains(event.relatedTarget)) hideTipLayer();
    });
    document.addEventListener("click", (event) => {
      const anchor = findTipAnchor(event.target);
      if (!anchor) return;
      if (anchor.closest(".markdown-content-editor")) return;
      if (event.target.closest("a, button")) return;
      event.stopPropagation();
      showTipLayer(anchor, true);
    }, true);
    document.addEventListener("pointerdown", (event) => {
      if (tipLayerAnchor && !findTipAnchor(event.target)) hideTipLayer();
    }, true);
    window.addEventListener("scroll", hideTipLayer, { capture: true, passive: true });
    window.addEventListener("resize", hideTipLayer);
    window.addEventListener("hashchange", hideTipLayer);
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => ensureTipLayer(), { once: true });
    } else {
      ensureTipLayer();
    }
  }

  // src/validate.js
  var DECORATION_LIMIT_PER_SEGMENT = 24;
  function countPrefixMatches(names, prefix) {
    return names.filter((name) => name.startsWith(prefix)).length;
  }
  function validateNyarkDownSource(source) {
    const text = String(source || "");
    const diagnostics = [];
    const report = (index, kind, detail = {}) => {
      diagnostics.push({ index, kind, ...detail });
    };
    const directivePattern = /\[(?:\/([a-z]{0,6})|([a-z]{1,6})=([^\]\r\n]{1,32}))\]/gi;
    let directiveCount = 0;
    let previousEnd = 0;
    let match;
    while ((match = directivePattern.exec(text)) !== null) {
      if (/\n[ \t]*\n/.test(text.slice(previousEnd, match.index))) directiveCount = 0;
      previousEnd = match.index + match[0].length;
      if (isEscapedDecorationStart(text, match.index)) continue;
      if (match[0].startsWith("[/")) {
        const closeName = match[1];
        if (closeName && !resolveDecorationName(closeName) && !resolveBracketTagName(closeName)) {
          const matches2 = countPrefixMatches(BRACKET_TAG_NAMES, closeName.toLowerCase());
          report(match.index, matches2 > 1 ? "ambiguous-tag" : "unknown-tag", { name: closeName });
        }
        continue;
      }
      const name = match[2];
      const resolved = resolveDecorationName(name);
      if (resolved) {
        if (parseDecorationValue(resolved, match[3]) === null) {
          report(match.index, "invalid-decoration-value", { name: resolved, value: match[3] });
        } else {
          directiveCount += 1;
          if (directiveCount > DECORATION_LIMIT_PER_SEGMENT) {
            report(match.index, "decoration-limit", { name: resolved });
          }
        }
        continue;
      }
      if (resolveBracketTagName(name) || resolveStandaloneTagName(name)) continue;
      const lower = name.toLowerCase();
      const matches = countPrefixMatches(BRACKET_TAG_NAMES, lower) + countPrefixMatches(STANDALONE_TAG_NAMES, lower);
      report(match.index, matches > 1 ? "ambiguous-tag" : "unknown-tag", { name });
    }
    const tipOpenPattern = /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]/g;
    while ((match = tipOpenPattern.exec(text)) !== null) {
      if (resolveBracketTagName(match[1]) !== "tip") continue;
      if (isEscapedDecorationStart(text, match.index)) continue;
      const innerStart = match.index + match[0].length;
      const closePattern = /\[\/([a-z]{0,6})\]/g;
      closePattern.lastIndex = innerStart;
      let tipClose = null;
      let candidate;
      while ((candidate = closePattern.exec(text)) !== null) {
        if (candidate.index - innerStart > 1e3) break;
        if (isBracketCloseTagFor(candidate[1], "tip")) {
          tipClose = candidate;
          break;
        }
      }
      if (!tipClose) {
        report(match.index, "unclosed-tip");
        continue;
      }
      const innerSource = text.slice(innerStart, tipClose.index);
      if (innerSource.includes("\n")) {
        report(match.index, "tip-multiline");
      }
      for (const openMatch of innerSource.matchAll(/\[([a-z]{1,6})=[^\]\r\n]{1,100}\]/g)) {
        if (resolveBracketTagName(openMatch[1]) === "tip") {
          report(match.index, "nested-tip");
          break;
        }
      }
    }
    const attachPattern = /\[([a-z]{1,6})=([^\]\s]+?)(?:\s*\/)?\]/g;
    while ((match = attachPattern.exec(text)) !== null) {
      if (resolveStandaloneTagName(match[1]) !== "attach") continue;
      if (isEscapedDecorationStart(text, match.index)) continue;
      if (match[2].length > ATTACH_ID_MAX_LENGTH) {
        report(match.index, "attach-id-too-long", { id: match[2] });
      }
    }
    diagnostics.sort((a, b) => a.index - b.index);
    return diagnostics;
  }

  // src/renderer.js
  var URL_REGEX = /(https?:\/\/(?:www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b(?:[-a-zA-Z0-9()@:%_\+.~#?&//=;]*))/g;
  var HASHTAG_REGEX = /(?<!&)#([^<>\/@#&\s]+)/g;
  var MENTION_REGEX = /@(\d+|[A-Za-z0-9._~!$()*,-]{1,32})/g;
  function resolveConfigText(value, fallback) {
    const resolved = typeof value === "function" ? value() : value;
    return resolved === void 0 || resolved === null ? fallback : String(resolved);
  }
  var INLINE_CONTENT_LIMITS = {
    "**": 500,
    __: 500,
    "*": 500,
    "~~": 500,
    "==": 500,
    "++": 500,
    "||": 1e3,
    "^": 200,
    "~": 200
  };
  function renderInlineMarkdown(source, { renderText, renderLinkLabel, sanitizeUrl, renderSyntax = () => "", renderAttachment = null, spoilerLabel = "" }) {
    const length = source.length;
    const renderPaired = (marker, inner) => {
      switch (marker) {
        case "**":
        case "__":
          return `${renderSyntax(marker)}<strong>${inner}</strong>${renderSyntax(marker)}`;
        case "*":
          return `${renderSyntax(marker)}<em>${inner}</em>${renderSyntax(marker)}`;
        case "~~":
          return `${renderSyntax(marker)}<del>${inner}</del>${renderSyntax(marker)}`;
        case "==":
          return `${renderSyntax(marker)}<mark class="markdown-mark">${inner}</mark>${renderSyntax(marker)}`;
        case "++":
          return `${renderSyntax(marker)}<ins>${inner}</ins>${renderSyntax(marker)}`;
        case "||":
          return `${renderSyntax(marker)}<span class="markdown-spoiler" role="button" tabindex="0" aria-expanded="false" aria-label="${spoilerLabel}"><span class="markdown-spoiler-content" aria-hidden="true">${inner}</span></span>${renderSyntax(marker)}`;
        case "^":
          return `${renderSyntax(marker)}<sup>${inner}</sup>${renderSyntax(marker)}`;
        case "~":
          return `${renderSyntax(marker)}<sub>${inner}</sub>${renderSyntax(marker)}`;
        default:
          return inner;
      }
    };
    const parseSequence = (start, stopMarker, limit) => {
      let output = "";
      let textStart = start;
      let index = start;
      const flushText = (end) => {
        if (end > textStart) output += renderText(source.slice(textStart, end));
      };
      while (index < length) {
        if (stopMarker && source.startsWith(stopMarker, index)) {
          flushText(index);
          return { output, next: index + stopMarker.length, closed: true };
        }
        if (index > limit) break;
        if (stopMarker && source[index] === "\n") break;
        const char = source[index];
        const pair = source.slice(index, index + 2);
        if (char === "`") {
          const closeIndex = source.indexOf("`", index + 1);
          const content = closeIndex === -1 ? "" : source.slice(index + 1, closeIndex);
          if (closeIndex === -1 || content.length < 1 || content.length > 500 || content.includes("\n")) {
            index += 1;
            continue;
          }
          flushText(index);
          output += `${renderSyntax("`")}<code>${escapeHtml(content)}</code>${renderSyntax("`")}`;
          index = closeIndex + 1;
          textStart = index;
          continue;
        }
        if (pair === "[[") {
          const closeIndex = source.indexOf("]]", index + 2);
          const content = closeIndex === -1 ? "" : source.slice(index + 2, closeIndex);
          if (closeIndex === -1 || content.length < 1 || content.length > 100 || content.includes("]") || content.includes("\n")) {
            index += 2;
            continue;
          }
          flushText(index);
          output += `${renderSyntax("[[")}<kbd class="markdown-kbd">${escapeHtml(content)}</kbd>${renderSyntax("]]")}`;
          index = closeIndex + 2;
          textStart = index;
          continue;
        }
        if (char === "[") {
          const rest = source.slice(index);
          const linkMatch = /^\[([^\]\r\n]{1,200})\]\((https?:\/\/[^\s<>"']{1,2048})\)/.exec(rest);
          if (linkMatch) {
            flushText(index);
            const safeUrl = sanitizeUrl(linkMatch[2]);
            output += safeUrl ? `${renderSyntax("[")}<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${renderLinkLabel(linkMatch[1])}</a>${renderSyntax("](")}${renderSyntax(linkMatch[2])}${renderSyntax(")")}` : renderText(linkMatch[0]);
            index += linkMatch[0].length;
            textStart = index;
            continue;
          }
          const attachMatch = matchAttachElementAt(rest);
          if (attachMatch && resolveStandaloneTagName(attachMatch[1]) === "attach") {
            flushText(index);
            const rendered = renderAttachment ? renderAttachment(attachMatch[2], attachMatch[0]) : null;
            output += rendered ?? renderSyntax(attachMatch[0]);
            index += attachMatch[0].length;
            textStart = index;
            continue;
          }
          const rubyMatch = /^\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/i.exec(rest);
          if (rubyMatch && resolveBracketTagName(rubyMatch[1]) === "ruby" && isBracketCloseTagFor(rubyMatch[4], "ruby")) {
            flushText(index);
            const rubyText = escapeHtml(rubyMatch[2]);
            const baseText = renderText(rubyMatch[3]);
            output += `${renderSyntax(`[${rubyMatch[1]}=${rubyMatch[2]}]`)}<ruby class="markdown-ruby">${baseText}<rp contenteditable="false">(</rp><rt class="markdown-rt" contenteditable="false">${rubyText}</rt><rp contenteditable="false">)</rp></ruby>${renderSyntax(`[/${rubyMatch[4]}]`)}`;
            index += rubyMatch[0].length;
            textStart = index;
            continue;
          }
          const tipOpen = /^\[([a-z]{1,6})=([^\]\r\n]{1,100})\]/.exec(rest);
          if (tipOpen && resolveBracketTagName(tipOpen[1]) === "tip") {
            const innerStart = index + tipOpen[0].length;
            const closePattern = /\[\/([a-z]{0,6})\]/g;
            closePattern.lastIndex = innerStart;
            let tipClose = null;
            let candidate;
            while ((candidate = closePattern.exec(source)) !== null) {
              if (candidate.index - innerStart > 1e3) break;
              if (isBracketCloseTagFor(candidate[1], "tip")) {
                tipClose = candidate;
                break;
              }
            }
            const innerSource = tipClose ? source.slice(innerStart, tipClose.index) : "";
            let hasNestedTip = false;
            if (innerSource) {
              for (const openMatch of innerSource.matchAll(/\[([a-z]{1,6})=[^\]\r\n]{1,100}\]/g)) {
                if (resolveBracketTagName(openMatch[1]) === "tip") {
                  hasNestedTip = true;
                  break;
                }
              }
            }
            if (tipClose && innerSource.length >= 1 && !innerSource.includes("\n") && !hasNestedTip) {
              flushText(index);
              textStart = index;
              const inner2 = parseSequence(innerStart, null, tipClose.index - 1);
              if (inner2.next === tipClose.index) {
                output += `${renderSyntax(`[${tipOpen[1]}=${tipOpen[2]}]`)}<span class="markdown-tip" tabindex="0">${inner2.output}<span class="markdown-tip-bubble" contenteditable="false">${escapeHtml(tipOpen[2])}</span></span>${renderSyntax(`[/${tipClose[1]}]`)}`;
                index = tipClose.index + tipClose[0].length;
                textStart = index;
                continue;
              }
            }
          }
          index += 1;
          continue;
        }
        const marker = ["**", "__", "~~", "==", "++", "||", "*", "^", "~"].find(
          (candidate) => source.startsWith(candidate, index)
        );
        if (!marker) {
          index += 1;
          continue;
        }
        flushText(index);
        textStart = index;
        const inner = parseSequence(
          index + marker.length,
          marker,
          Math.min(limit, index + marker.length + INLINE_CONTENT_LIMITS[marker])
        );
        if (!inner.closed || inner.next - marker.length <= index + marker.length) {
          index += marker.length;
          continue;
        }
        output += renderPaired(marker, inner.output);
        index = inner.next;
        textStart = index;
      }
      flushText(index);
      return { output, next: index, closed: false };
    };
    return parseSequence(0, null, length).output;
  }
  function parseTableAlignments(delimiterLine) {
    const cells = delimiterLine.trim().replace(/^\||\|$/g, "").split("|");
    return cells.map((cell) => {
      const trimmed = cell.trim();
      const left = trimmed.startsWith(":");
      const right = trimmed.endsWith(":");
      if (left && right) return "center";
      if (right) return "right";
      if (left) return "left";
      return "";
    });
  }
  function isTableDelimiter(line) {
    if (!line.includes("|")) return false;
    const cells = line.trim().replace(/^\||\|$/g, "").split("|");
    if (cells.length === 0) return false;
    return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
  }
  function splitTableCells(line) {
    return line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  }
  function splitParagraphAtAttachments(text) {
    const parts = [];
    let index = 0;
    let textStart = 0;
    while (index < text.length) {
      const char = text[index];
      if (char === "`") {
        const close = text.indexOf("`", index + 1);
        index = close === -1 ? index + 1 : close + 1;
        continue;
      }
      if (char === "\\") {
        index += 2;
        continue;
      }
      if (char === "[") {
        const match = matchAttachElementAt(text.slice(index));
        if (match && resolveStandaloneTagName(match[1]) === "attach") {
          if (index > textStart) parts.push({ type: "text", value: text.slice(textStart, index) });
          parts.push({ type: "attach", value: match[0] });
          index += match[0].length;
          textStart = index;
          continue;
        }
      }
      index += 1;
    }
    if (parts.length === 0) return null;
    if (textStart < text.length) parts.push({ type: "text", value: text.slice(textStart) });
    return parts;
  }
  function renderLimitedMarkdown(input, {
    renderText = escapeHtml,
    renderLinkLabel = escapeHtml,
    sanitizeUrl = getSafeLinkUrl,
    renderSyntax = () => "",
    allowHeadings = true,
    allowBlockquotes = true,
    codeBlockChrome = true,
    editorSyntax = false,
    renderAttachment = null,
    spoilerLabel = "\u30CD\u30BF\u30D0\u30EC\u3092\u8868\u793A",
    copyLabel = "\u30B3\u30D4\u30FC",
    copyIcon = ""
  } = {}) {
    const original = typeof input === "string" ? input : "";
    let prefix = "\uE000";
    while (original.includes(prefix)) prefix += "\uE000";
    const escaped = [];
    const source = original.replace(/^```[^`\r\n]*\r?\n[\s\S]*?^```\s*$|`[^`\r\n]{1,500}`|\\(\*\*|__|~~|\|\||==|\+\+)|\\([\\`*_[\]{}()#+\-.!~^=|>\/])/gm, (match, pair, character) => {
      if (pair === void 0 && character === void 0) return match;
      const token = `${prefix}${escaped.length}\uE001`;
      escaped.push(pair ?? character);
      return token;
    });
    const inlineOptions = {
      renderText,
      renderLinkLabel,
      sanitizeUrl,
      renderSyntax,
      renderAttachment,
      spoilerLabel
    };
    const renderInline = (value) => renderInlineMarkdown(value, inlineOptions);
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    const output = [];
    const paragraphLines = [];
    const flushParagraph = () => {
      if (paragraphLines.length === 0) return;
      const text = paragraphLines.join("\n");
      paragraphLines.length = 0;
      const parts = renderAttachment && !editorSyntax ? splitParagraphAtAttachments(text) : null;
      if (!parts) {
        output.push(`<p>${renderInline(text)}</p>`);
        return;
      }
      for (const part of parts) {
        if (part.type === "attach") {
          output.push(renderInline(part.value));
          continue;
        }
        const trimmed = part.value.replace(/^\n+|\n+$/g, "");
        if (trimmed.trim() === "") continue;
        output.push(`<p>${renderInline(trimmed)}</p>`);
      }
    };
    for (let index = 0; index < lines.length; ) {
      const line = lines[index];
      if (/^```[^`\r\n]*$/.test(line)) {
        let endIndex = index + 1;
        while (endIndex < lines.length && !/^```\s*$/.test(lines[endIndex])) {
          endIndex += 1;
        }
        if (endIndex < lines.length) {
          flushParagraph();
          const codeText = lines.slice(index + 1, endIndex).join("\n");
          const code = escapeHtml(codeText);
          const openingFence = renderSyntax(line.trimEnd());
          const closingFence = renderSyntax("```");
          if (!codeBlockChrome) {
            output.push(
              `<pre><code>${openingFence ? `${openingFence}
` : ""}${code}${closingFence ? `
${closingFence}` : ""}</code></pre>`
            );
            index = endIndex + 1;
            continue;
          }
          const fenceInfo = line.slice(3).trim();
          const language = fenceInfo ? normalizeCodeLanguage(fenceInfo) : detectCodeLanguage(codeText);
          output.push(
            `<div class="markdown-code-block"><div class="markdown-code-header" contenteditable="false"><span class="markdown-code-language">${escapeHtml(language.name)}</span><button type="button" class="markdown-code-copy" aria-label="${escapeHtml(copyLabel)}" title="${escapeHtml(copyLabel)}">${copyIcon}</button></div><pre><code>${code}</code></pre></div>`
          );
          index = endIndex + 1;
          continue;
        }
      }
      if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        flushParagraph();
        const syntax = renderSyntax(line);
        output.push(syntax ? `<p class="markdown-editor-rule">${syntax}</p>` : '<hr class="markdown-hr">');
        index += 1;
        continue;
      }
      if (line.includes("|") && index + 1 < lines.length && isTableDelimiter(lines[index + 1])) {
        flushParagraph();
        const headerCells = splitTableCells(line);
        const alignments = parseTableAlignments(lines[index + 1]);
        index += 2;
        const bodyRows = [];
        while (index < lines.length && lines[index].includes("|") && lines[index].trim() !== "") {
          bodyRows.push(splitTableCells(lines[index]));
          index += 1;
        }
        const thead = `<thead><tr>${headerCells.map((cell, i) => {
          const align = alignments[i] ? ` style="text-align:${alignments[i]}"` : "";
          return `<th${align}>${renderInline(cell)}</th>`;
        }).join("")}</tr></thead>`;
        const tbody = `<tbody>${bodyRows.map((row) => {
          const cells = editorSyntax ? row : headerCells.map((_, i) => row[i] || "");
          return `<tr>${cells.map((cell, i) => {
            const align = alignments[i] ? ` style="text-align:${alignments[i]}"` : "";
            return `<td${align}>${renderInline(cell)}</td>`;
          }).join("")}</tr>`;
        }).join("")}</tbody>`;
        output.push(`<div class="markdown-table-wrapper"><table class="markdown-table">${thead}${tbody}</table></div>`);
        continue;
      }
      const headingMatch = /^(#{1,6})\s+([^\s].*)$/.exec(line);
      if (!allowHeadings && headingMatch) {
        flushParagraph();
        output.push(
          `<p>${renderSyntax(headingMatch[1])} ${renderInline(headingMatch[2])}</p>`
        );
        index += 1;
        continue;
      }
      if (allowHeadings && headingMatch) {
        flushParagraph();
        const level = headingMatch[1].length;
        const marker = renderSyntax(headingMatch[1]);
        output.push(
          `<h${level}>${marker ? `${marker} ` : ""}${renderInline(headingMatch[2])}</h${level}>`
        );
        index += 1;
        continue;
      }
      const quoteMatch = /^> (.*)$/.exec(line);
      if (!allowBlockquotes && quoteMatch) {
        flushParagraph();
        output.push(
          `<p>${renderSyntax(">")} ${renderInline(quoteMatch[1])}</p>`
        );
        index += 1;
        continue;
      }
      if (allowBlockquotes && quoteMatch) {
        flushParagraph();
        const quoteLines = [];
        while (index < lines.length && /^> /.test(lines[index])) {
          quoteLines.push(lines[index].replace(/^> /, ""));
          index += 1;
        }
        const marker = renderSyntax(">");
        output.push(
          `<blockquote>${marker ? quoteLines.map((quoteLine) => `${marker} ${renderInline(quoteLine)}`).join("<br>") : renderInline(quoteLines.join("\n"))}</blockquote>`
        );
        continue;
      }
      const unorderedMatch = /^[-*+]\s+(.+)$/.exec(line);
      if (unorderedMatch) {
        flushParagraph();
        const items = [];
        while (index < lines.length) {
          const itemMatch = /^[-*+]\s+(.+)$/.exec(lines[index]);
          if (!itemMatch) break;
          const marker = lines[index].match(/^[-*+]\s+/)?.[0] || "";
          const itemText = itemMatch[1];
          const taskMatch = /^\[([ xX])\]\s*(.*)$/.exec(itemText);
          if (taskMatch) {
            const isChecked = taskMatch[1].toLowerCase() === "x";
            items.push(
              `<li class="markdown-task-item"><input type="checkbox" class="markdown-task-checkbox" ${isChecked ? "checked" : ""} disabled aria-disabled="true"> ${renderInline(taskMatch[2])}</li>`
            );
          } else {
            items.push(
              `<li>${renderSyntax(marker)}${renderInline(itemText)}</li>`
            );
          }
          index += 1;
        }
        output.push(`<ul>${items.join("")}</ul>`);
        continue;
      }
      const orderedMatch = /^\d{1,3}[.)]\s+(.+)$/.exec(line);
      if (orderedMatch) {
        flushParagraph();
        const items = [];
        while (index < lines.length) {
          const itemMatch = /^\d{1,3}[.)]\s+(.+)$/.exec(lines[index]);
          if (!itemMatch) break;
          const marker = lines[index].match(/^\d{1,3}[.)]\s+/)?.[0] || "";
          items.push(
            `<li>${renderSyntax(marker)}${renderInline(itemMatch[1])}</li>`
          );
          index += 1;
        }
        output.push(`<ol>${items.join("")}</ol>`);
        continue;
      }
      if (line.trim() === "" && (!editorSyntax || line === "")) {
        flushParagraph();
        output.push('<p class="markdown-empty-line"><br></p>');
        index += 1;
        continue;
      }
      paragraphLines.push(line);
      index += 1;
    }
    flushParagraph();
    let result = output.join("");
    escaped.forEach((character, index) => {
      result = result.replaceAll(`${prefix}${index}\uE001`, `${renderSyntax("\\")}${escapeHtml(character)}`);
    });
    return result;
  }
  function createNyarkDownRenderer(config = {}) {
    const resolveUserById = typeof config.resolveUserById === "function" ? config.resolveUserById : null;
    const resolveUserByHandleId = typeof config.resolveUserByHandleId === "function" ? config.resolveUserByHandleId : null;
    const getCustomEmojiSet = typeof config.getCustomEmojiSet === "function" ? config.getCustomEmojiSet : null;
    const customEmojiBaseUrl = typeof config.customEmojiBaseUrl === "string" ? config.customEmojiBaseUrl : "";
    const getEmoji = (str) => {
      const setting = (typeof config.getEmojiSetting === "function" ? config.getEmojiSetting() : null) || "twemoji";
      return convertEmoji(str, setting);
    };
    const renderNyarkDown2 = (text, {
      allowMarkdown = false,
      editorSyntax = false,
      allowContentDecorations = false,
      codeBlockChrome = true,
      renderAttachment = null,
      allowAnimations = false,
      userCache = /* @__PURE__ */ new Map()
    } = {}) => {
      void allowAnimations;
      const renderSyntax = (syntax) => editorSyntax ? `<span class="markdown-syntax">${escapeHtml(syntax)}</span>` : "";
      const replaceCustomEmoji = (value) => replaceCustomEmojis(value, {
        customEmojiSet: getCustomEmojiSet ? getCustomEmojiSet() : null,
        baseUrl: customEmojiBaseUrl,
        editorSyntax
      });
      const decorationDefaults = {
        color: null,
        size: 1,
        rotate: 0,
        x: 0,
        y: 0
      };
      const decoration = { ...decorationDefaults };
      const renderPlainText = (standardText) => {
        const urls = [];
        let processed = unescapeDecorationEscapes(standardText).replace(
          URL_REGEX,
          (url) => {
            const placeholder = `%%URL_${urls.length}%%`;
            urls.push(url);
            return placeholder;
          }
        );
        processed = escapeHtml(processed);
        processed = replaceCustomEmoji(processed);
        processed = getEmoji(processed);
        processed = processed.replace(HASHTAG_REGEX, (_, tagName) => {
          if (/^\d+$/.test(tagName)) {
            const numericId = parseInt(tagName, 10);
            const user = resolveUserById ? resolveUserById(numericId, userCache) : null;
            if (user) {
              const userName = user.name || `user${numericId}`;
              return `<a href="#profile/${numericId}" class="hashtag-mention">#${getEmoji(escapeHtml(userName))}</a>`;
            }
          }
          return `<a href="#search/${encodeURIComponent(tagName)}">#${getEmoji(tagName)}</a>`;
        });
        processed = processed.replace(MENTION_REGEX, (match, token) => {
          if (/^\d+$/.test(token)) {
            const numericId = parseInt(token, 10);
            const user = resolveUserById ? resolveUserById(numericId, userCache) : null;
            if (user) {
              const userName = user.name || `user${numericId}`;
              return `<a href="#profile/${numericId}">@${getEmoji(escapeHtml(userName))}</a>`;
            }
            return match;
          }
          const handleUser = resolveUserByHandleId ? resolveUserByHandleId(token, userCache) : null;
          if (handleUser) {
            const userName = handleUser.name || `user${handleUser.id}`;
            return `<a href="#profile/${Number(handleUser.id)}">@${getEmoji(escapeHtml(userName))}</a>`;
          }
          return match;
        });
        processed = processed.replace(
          /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/gi,
          (match, openName, rt, base, closeName) => resolveBracketTagName(openName) === "ruby" && isBracketCloseTagFor(closeName, "ruby") ? `<ruby class="nyarkdown-ruby">${base}<rp contenteditable="false">(</rp><rt class="nyarkdown-rt" contenteditable="false">${rt}</rt><rp contenteditable="false">)</rp></ruby>` : match
        );
        processed = processed.replace(
          /\[([a-z]{1,6})=([^\]\r\n]{1,100})\]([^\[\r\n]{1,200})\[\/([a-z]{0,6})\]/gi,
          (match, openName, tipText, base, closeName) => resolveBracketTagName(openName) === "tip" && isBracketCloseTagFor(closeName, "tip") ? `<span class="nyarkdown-tip" tabindex="0">${base}<span class="nyarkdown-tip-bubble">${tipText}</span></span>` : match
        );
        urls.forEach((url, index) => {
          const placeholder = `%%URL_${index}%%`;
          const safeUrl = getSafeHttpUrl(url);
          const displayUrl = decodeHtmlEntities(url);
          const link = safeUrl ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(displayUrl)}</a>` : escapeHtml(displayUrl);
          processed = processed.replace(placeholder, link);
        });
        return processed.replace(/\n/g, "<br>");
      };
      const getDecorationStyle = (segment) => {
        const styles = [];
        if (decoration.color) styles.push(`color:${decoration.color}`);
        if (decoration.size !== 1) styles.push(`font-size:${decoration.size}em`);
        if (decoration.rotate || decoration.x || decoration.y) {
          const xUnit = containsWideCharacter(segment) ? "em" : "ch";
          styles.push("display:inline-block");
          styles.push(
            `transform:translate(${decoration.x}${xUnit},${-decoration.y}em) rotate(${decoration.rotate}deg)`
          );
          styles.push("transform-origin:center");
        }
        return styles.join(";");
      };
      const isValidDecorationDirective = (match) => {
        const isReset = match[0].startsWith("[/");
        if (isReset) {
          const resetName = match[1] ? resolveDecorationName(match[1]) : "all";
          return Boolean(resetName);
        }
        const name = match[2] ? resolveDecorationName(match[2]) : null;
        return Boolean(name && parseDecorationValue(name, match[3]) !== null);
      };
      const renderDecorationSyntax = (standardText) => {
        let output = "";
        let previousIndex = 0;
        let match;
        DECORATION_DIRECTIVE_PATTERN.lastIndex = 0;
        while ((match = DECORATION_DIRECTIVE_PATTERN.exec(standardText)) !== null) {
          if (isEscapedDecorationStart(standardText, match.index)) continue;
          output += renderPlainText(standardText.slice(previousIndex, match.index));
          output += isValidDecorationDirective(match) ? renderSyntax(match[0]) : renderPlainText(match[0]);
          previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
        }
        return output + renderPlainText(standardText.slice(previousIndex));
      };
      const renderDecoratedText = (standardText) => {
        if (!allowContentDecorations) {
          return editorSyntax ? renderDecorationSyntax(standardText) : renderPlainText(standardText);
        }
        DECORATION_DIRECTIVE_PATTERN.lastIndex = 0;
        let output = "";
        let previousIndex = 0;
        let directiveCount = 0;
        let match;
        const renderSegment = (segment) => {
          if (!segment) return "";
          const rendered = renderPlainText(segment);
          const style = getDecorationStyle(segment);
          return style ? `<span class="nyarkdown-decoration" style="${escapeHtml(style)}">${rendered}</span>` : rendered;
        };
        while ((match = DECORATION_DIRECTIVE_PATTERN.exec(standardText)) !== null) {
          if (isEscapedDecorationStart(standardText, match.index)) continue;
          output += renderSegment(standardText.slice(previousIndex, match.index));
          const isReset = match[0].startsWith("[/");
          const resetName = isReset ? match[1] ? resolveDecorationName(match[1]) : "all" : null;
          if (isReset && resetName) {
            if (resetName === "all") {
              Object.assign(decoration, decorationDefaults);
            } else {
              decoration[resetName] = decorationDefaults[resetName];
            }
            output += renderSyntax(match[0]);
            previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
            continue;
          }
          const name = match[2] ? resolveDecorationName(match[2]) : null;
          const parsedValue = name ? parseDecorationValue(name, match[3]) : null;
          if (name && parsedValue !== null && directiveCount < 24) {
            directiveCount += 1;
            decoration[name] = parsedValue;
            output += renderSyntax(match[0]);
            previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
            continue;
          }
          output += renderSegment(match[0]);
          previousIndex = DECORATION_DIRECTIVE_PATTERN.lastIndex;
        }
        return output + renderSegment(standardText.slice(previousIndex));
      };
      const normalizedText = decodeHtmlEntities(String(text || ""));
      if (!allowMarkdown) {
        const strippedText = normalizedText.replace(
          new RegExp(`\\[([a-z]{1,6})=([^\\]\\s]{1,${ATTACH_ID_MAX_LENGTH}}?)(?:\\s*\\/)?\\]`, "g"),
          (match, name, _id, offset, whole) => resolveStandaloneTagName(name) === "attach" && !isEscapedDecorationStart(whole, offset) ? "" : match
        );
        return renderDecoratedText(strippedText);
      }
      return renderLimitedMarkdown(normalizedText, {
        renderText: (chunk) => renderDecoratedText(chunk),
        renderLinkLabel: (label) => renderPlainText(label),
        sanitizeUrl: getSafeHttpUrl,
        renderSyntax,
        codeBlockChrome,
        editorSyntax,
        renderAttachment,
        spoilerLabel: resolveConfigText(config.spoilerLabel, "\u30CD\u30BF\u30D0\u30EC\u3092\u8868\u793A"),
        copyLabel: resolveConfigText(config.copyLabel, "\u30B3\u30D4\u30FC"),
        copyIcon: typeof config.copyIcon === "string" ? config.copyIcon : ""
      });
    };
    const validateNyarkDown2 = (source) => validateNyarkDownSource(source);
    return { renderNyarkDown: renderNyarkDown2, validateNyarkDown: validateNyarkDown2, getEmoji };
  }

  // src/index.js
  var defaultRenderer = createNyarkDownRenderer();
  function renderNyarkDown(source, options) {
    return defaultRenderer.renderNyarkDown(source, options);
  }
  function validateNyarkDown(source) {
    return defaultRenderer.validateNyarkDown(source);
  }
  return __toCommonJS(index_exports);
})();
