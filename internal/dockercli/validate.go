package dockercli

import "regexp"

var namePattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]*$`)

func ValidName(name string) bool {
	return len(name) <= 128 && namePattern.MatchString(name)
}
