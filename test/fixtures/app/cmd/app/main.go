// A stand-in for a Golara application: route:list --json and serve.
package main

import (
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
)

func main() {
	args := os.Args[1:]
	if len(args) > 0 && args[0] == "route:list" {
		// Every route is declared on the line of routes/web.go naming
		// "home", as route:list reads it from the program it built.
		line := 4
		if src, err := os.ReadFile("routes/web.go"); err == nil {
			if i := strings.Index(string(src), `"home"`); i >= 0 {
				line = 1 + strings.Count(string(src[:i]), "\n")
			}
		}
		def := fmt.Sprintf("routes/web.go:%d", line)
		fmt.Println(`[{"domain":null,"method":"GET|HEAD","uri":"/","name":"home","action":"Closure","definition":"` + def + `"},` +
			`{"domain":null,"method":"GET|HEAD","uri":"/profile","name":"profile.edit","action":"ProfileController.Edit","definition":"` + def + `"},` +
			`{"domain":null,"method":"POST","uri":"/ideas","name":null,"action":"IdeaController.Store","definition":"` + def + `"}]`)
		return
	}
	// migrate and migrate:fresh leave a file in the app root, for the tests
	// to see that they ran.
	if len(args) > 0 && (args[0] == "migrate" || args[0] == "migrate:fresh") {
		if err := os.WriteFile(strings.ReplaceAll(args[0], ":", "-")+".ran", nil, 0o600); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		fmt.Println("   INFO  Nothing to migrate.")
		return
	}
	if len(args) > 0 && args[0] == "serve" {
		args = args[1:]
	}
	fs := flag.NewFlagSet("serve", flag.ExitOnError)
	port := fs.String("port", "8000", "")
	_ = fs.Parse(args)
	ln, err := net.Listen("tcp", "127.0.0.1:"+*port)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("\n   INFO  Server running on [http://%s].\n\n", ln.Addr())
	_ = http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, "fake app") }))
}
