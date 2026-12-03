package mail

import (
	"errors"
	"strings"
	"testing"
)

func view() *MessageView {
	return &MessageView{
		FromName: "Prof. Schmidt", FromAddress: "schmidt@uni.edu", To: []string{"me@uni.edu"},
		Subject: "Klausurtermin verschoben", Body: "Die Klausur findet am 14. Januar statt. Raum A1.",
		HasAttachment: true, IsStarred: false, Folder: "INBOX", AccountID: "acc-1",
	}
}

func leaf(field, match, value string) Expr {
	return Expr{Op: "match", Field: field, Match: match, Value: value}
}

func matches(t *testing.T, e Expr) bool {
	t.Helper()
	c, err := Compile(&e)
	if err != nil {
		t.Fatalf("compile: %v", err)
	}
	return c.Matches(view())
}

func TestExprLeaves(t *testing.T) {
	cases := []struct {
		name string
		e    Expr
		want bool
	}{
		{"contains subject", leaf("subject", "contains", "klausur"), true},
		{"case sensitive miss", Expr{Op: "match", Field: "subject", Match: "contains", Value: "klausur", CaseSensitive: true}, false},
		{"case sensitive hit", Expr{Op: "match", Field: "subject", Match: "contains", Value: "Klausur", CaseSensitive: true}, true},
		{"equals address", leaf("from_address", "equals", "SCHMIDT@uni.edu"), true},
		{"starts with", leaf("subject", "starts_with", "klausur"), true},
		{"ends with", leaf("subject", "ends_with", "verschoben"), true},
		{"from covers name and address", leaf("from", "contains", "prof. schmidt"), true},
		{"from name only", leaf("from_name", "contains", "uni.edu"), false},
		{"to", leaf("to", "contains", "me@uni"), true},
		{"body", leaf("body", "contains", "raum a1"), true},
		{"any finds subject and body", leaf("any", "contains", "14. januar"), true},
		{"regex alternatives", leaf("subject", "regex", "pr[uü]fung|klausur"), true},
		{"regex anchored miss", leaf("subject", "regex", "^verschoben"), false},
		{"regex across fields", leaf("any", "regex", `\d{2}\. Januar`), true},
		{"bool true", leaf("has_attachment", "equals", "true"), true},
		{"bool false value", leaf("is_starred", "equals", "false"), true},
		{"bool mismatch", leaf("is_starred", "equals", "true"), false},
		{"folder", leaf("folder", "equals", "inbox"), true},
		{"account", leaf("account", "equals", "acc-2"), false},
	}
	for _, c := range cases {
		if got := matches(t, c.e); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

func TestExprCombinators(t *testing.T) {
	yes := leaf("subject", "contains", "klausur")
	yes2 := leaf("from", "contains", "schmidt")
	no := leaf("subject", "contains", "newsletter")
	no2 := leaf("body", "contains", "rabatt")

	cases := []struct {
		name string
		e    Expr
		want bool
	}{
		{"and all true", Expr{Op: "and", Children: []Expr{yes, yes2}}, true},
		{"and one false", Expr{Op: "and", Children: []Expr{yes, no}}, false},
		{"or one true", Expr{Op: "or", Children: []Expr{no, yes}}, true},
		{"or none true", Expr{Op: "or", Children: []Expr{no, no2}}, false},
		{"not", Expr{Op: "not", Children: []Expr{no}}, true},
		{"not true", Expr{Op: "not", Children: []Expr{yes}}, false},
		{"xor exactly one", Expr{Op: "xor", Children: []Expr{yes, no}}, true},
		{"xor both", Expr{Op: "xor", Children: []Expr{yes, yes2}}, false},
		{"xor none", Expr{Op: "xor", Children: []Expr{no, no2}}, false},
		{"xor three, one true", Expr{Op: "xor", Children: []Expr{yes, no, no2}}, true},
		{"xor three, two true", Expr{Op: "xor", Children: []Expr{yes, yes2, no}}, false},
		// WENN (x UND y) ODER NICHT z
		{"(yes and no) or not no2", Expr{Op: "or", Children: []Expr{{Op: "and", Children: []Expr{yes, no}}, {Op: "not", Children: []Expr{no2}}}}, true},
		{"(yes and no) or not yes", Expr{Op: "or", Children: []Expr{{Op: "and", Children: []Expr{yes, no}}, {Op: "not", Children: []Expr{yes}}}}, false},
		{"single-child and", Expr{Op: "and", Children: []Expr{yes}}, true},
	}
	for _, c := range cases {
		if got := matches(t, c.e); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

func TestExprValidation(t *testing.T) {
	deep := leaf("subject", "contains", "x")
	for i := 0; i < maxExprDepth; i++ {
		deep = Expr{Op: "not", Children: []Expr{deep}}
	}
	many := Expr{Op: "or"}
	for i := 0; i < maxExprNodes+1; i++ {
		many.Children = append(many.Children, leaf("subject", "contains", "x"))
	}
	bad := map[string]Expr{
		"unknown op":        {Op: "nand", Children: []Expr{leaf("subject", "contains", "x")}},
		"empty and":         {Op: "and"},
		"xor with one":      {Op: "xor", Children: []Expr{leaf("subject", "contains", "x")}},
		"not with two":      {Op: "not", Children: []Expr{leaf("subject", "contains", "x"), leaf("subject", "contains", "y")}},
		"unknown field":     leaf("colour", "contains", "x"),
		"unknown match":     leaf("subject", "sounds_like", "x"),
		"bad regex":         leaf("subject", "regex", "([a-z"),
		"regex too long":    leaf("subject", "regex", strings.Repeat("a", maxRegexLen+1)),
		"value too long":    leaf("subject", "contains", strings.Repeat("a", maxValueLen+1)),
		"bool with contain": leaf("has_attachment", "contains", "true"),
		"bool bad value":    leaf("is_read", "equals", "maybe"),
		"too deep":          deep,
		"too many nodes":    many,
	}
	for name, e := range bad {
		e := e
		if _, err := Compile(&e); err == nil || !errors.Is(err, ErrInvalidRule) {
			t.Errorf("%s: expected ErrInvalidRule, got %v", name, err)
		}
	}
	if _, err := ParseExpr([]byte(`{"op":`)); !errors.Is(err, ErrInvalidRule) {
		t.Errorf("broken JSON must be an invalid rule, got %v", err)
	}
	// A pathological regex stays fast with RE2 (no catastrophic backtracking).
	e := leaf("body", "regex", `(a+)+$`)
	c, _ := Compile(&e)
	v := &MessageView{Body: strings.Repeat("a", 50000) + "b"}
	if c.Matches(v) {
		t.Error("must not match")
	}
}

func TestParseExprJSON(t *testing.T) {
	raw := `{"op":"or","children":[{"op":"and","children":[
		{"op":"match","field":"from","match":"contains","value":"schmidt"},
		{"op":"match","field":"subject","match":"regex","value":"klausur|pr(ü|ue)fung"}]},
		{"op":"not","children":[{"op":"match","field":"body","match":"contains","value":"newsletter"}]}]}`
	c, err := ParseExpr([]byte(raw))
	if err != nil {
		t.Fatal(err)
	}
	if !c.Matches(view()) {
		t.Error("expected a match")
	}
}

func TestValidateActions(t *testing.T) {
	ok := []Actions{
		{MoveToFolder: SpamFolder},
		{Highlight: &Highlight{Color: "#FACC15", Hours: 24}},
		{Highlight: &Highlight{Color: "#FACC15", UntilRead: true}},
		{Notify: true, ShowInFeed: true},
	}
	for i, a := range ok {
		a := a
		if err := ValidateActions(&a); err != nil {
			t.Errorf("case %d should be valid: %v", i, err)
		}
	}
	bad := []Actions{
		{},
		{Highlight: &Highlight{Color: "gelb", Hours: 1}},
		{Highlight: &Highlight{Color: "#FACC15", Hours: 0}},
		{Highlight: &Highlight{Color: "#FACC15", Hours: 24*30 + 1}},
		{MoveToFolder: "a\nb"},
		{MoveToFolder: strings.Repeat("x", 201)},
	}
	for i, a := range bad {
		a := a
		if err := ValidateActions(&a); err == nil {
			t.Errorf("bad case %d should be rejected", i)
		}
	}
}
