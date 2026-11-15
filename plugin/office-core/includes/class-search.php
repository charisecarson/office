<?php
/**
 * Поиск по названиям узлов, заметкам, карточкам стен и промтам досок (ТЗ, раздел 6, экран 11; DECISIONS № 209–219, 274).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- свои таблицы, имена из Schema::table(), значения идут через плейсхолдеры, списки id приведены к int.

/**
 * Четыре группы результатов: nodes (проекты, направления, задачи, подзадачи — по названию), notes (заметки задач и проектов),
 * cards (карточки сводных и справочника), prompts (промты досок, только office_manage). Слова запроса связаны по «И» и ищутся по началу слова: у русских слов
 * отрезается окончание. Слова, которые FULLTEXT не индексирует (короткие и стоп-слова InnoDB), ищутся через LIKE.
 */
final class Search {

	public const MAX_TERMS      = 8;
	public const MAX_LENGTH     = 200;
	public const DEFAULT_LIMIT  = 50;
	public const MAX_LIMIT      = 100;
	public const SNIPPET_BEFORE = 60;
	public const SNIPPET_LENGTH = 240;

	/**
	 * Стоп-слова InnoDB по умолчанию (не короче трёх знаков): FULLTEXT их не ищет.
	 */
	private const STOPWORDS = array( 'about', 'are', 'com', 'for', 'from', 'how', 'that', 'the', 'this', 'was', 'what', 'when', 'where', 'who', 'will', 'with', 'und', 'www' );

	/**
	 * Что может стоять перед началом слова в тексте. LIKE по началу слова, как у FULLTEXT: «тз» не находит «отзывы».
	 */
	private const WORD_STARTS = array( '', ' ', "\n", '(', '[', '{', '"', "'", '«', '“', '„', '-', '–', '—', '/', '\\', '.', ',', ':', ';', '!', '?', '@', '#', '=', '*', '&', '+', '|', '<', '>' );

	/**
	 * Окончания русских слов, длинные первыми. Отрезается одно, остаток не короче трёх знаков.
	 */
	private const ENDINGS = array(
		'ыми',
		'ими',
		'ого',
		'его',
		'ому',
		'ему',
		'ами',
		'ями',
		'иях',
		'иям',
		'ией',
		'ием',
		'ать',
		'ять',
		'ить',
		'еть',
		'ует',
		'ают',
		'яют',
		'ешь',
		'ишь',
		'ете',
		'ите',
		'ов',
		'ев',
		'ей',
		'ий',
		'ый',
		'ой',
		'ая',
		'яя',
		'ое',
		'ее',
		'ые',
		'ие',
		'ых',
		'их',
		'ую',
		'юю',
		'ом',
		'ем',
		'ах',
		'ях',
		'ам',
		'ям',
		'ию',
		'ия',
		'ью',
		'ья',
		'ье',
		'ют',
		'ут',
		'ет',
		'ит',
		'ат',
		'ят',
		'ла',
		'ли',
		'ло',
		'ся',
		'а',
		'я',
		'о',
		'е',
		'ы',
		'и',
		'у',
		'ю',
		'ь',
		'й',
	);

	/**
	 * Был ли в текущем поиске запрос, который база отклонила.
	 *
	 * @var bool
	 */
	private static bool $failed = false;

	/**
	 * Минимальная длина слова в индексе InnoDB на этом сервере.
	 */
	public static function min_token(): int {
		static $size = null;
		if ( null === $size ) {
			global $wpdb;
			$row  = $wpdb->get_row( "SHOW VARIABLES LIKE 'innodb_ft_min_token_size'", ARRAY_A );
			$size = $row ? max( 1, (int) $row['Value'] ) : 3;
		}
		return $size;
	}

	/**
	 * Основа слова: у русских слов отрезано окончание, остальные слова без изменений.
	 *
	 * @param string $word Слово в нижнем регистре.
	 */
	public static function stem( string $word ): string {
		if ( ! preg_match( '/^[а-яё]+$/u', $word ) ) {
			return $word;
		}
		$len = mb_strlen( $word, 'UTF-8' );
		foreach ( self::ENDINGS as $ending ) {
			$cut = mb_strlen( $ending, 'UTF-8' );
			if ( $len - $cut >= 3 && str_ends_with( $word, $ending ) ) {
				return mb_substr( $word, 0, $len - $cut, 'UTF-8' );
			}
		}
		return $word;
	}

	/**
	 * Слова запроса в виде основ: не больше восьми, без повторов.
	 *
	 * @param string $q Запрос.
	 * @return list<string>
	 */
	public static function terms( string $q ): array {
		preg_match_all( '/[\p{L}\p{N}_]+/u', mb_strtolower( $q, 'UTF-8' ), $m );
		$words = $m[0];
		// Предлоги из одной буквы («к», «в», «с») не ищутся, если в запросе есть слова длиннее.
		if ( array_filter( $words, static fn( $w ) => mb_strlen( $w, 'UTF-8' ) > 1 ) ) {
			$words = array_filter( $words, static fn( $w ) => mb_strlen( $w, 'UTF-8' ) > 1 );
		}
		$out = array();
		foreach ( $words as $word ) {
			$out[ self::stem( mb_substr( $word, 0, 50, 'UTF-8' ) ) ] = true;
			if ( count( $out ) >= self::MAX_TERMS ) {
				break;
			}
		}
		return array_map( 'strval', array_keys( $out ) );
	}

	/**
	 * Поиск.
	 *
	 * @param int    $user_id Пользователь.
	 * @param string $q       Запрос от клиента.
	 * @param bool   $archive Включать ли архив.
	 * @param int    $limit   Сколько результатов в каждой группе.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function run( int $user_id, string $q, bool $archive, int $limit = self::DEFAULT_LIMIT ) {
		$q = Text::line( $q );
		if ( Text::length( $q ) > self::MAX_LENGTH ) {
			return Db::bad( 'office_too_long', 'Запрос не длиннее ' . self::MAX_LENGTH . ' знаков.' );
		}
		$terms = self::terms( $q );
		if ( ! $terms || Text::length( implode( '', $terms ) ) < 2 ) {
			return Db::bad( 'office_short_query', 'Введи хотя бы два знака: слово или его начало.' );
		}
		$limit = max( 1, min( self::MAX_LIMIT, $limit ) );

		// Клиенту архив не открывается, даже если флажок пришёл в запросе.
		$archive = $archive && office_can_manage( $user_id );

		$projects = office_readable_project_ids( $user_id );
		$hidden   = self::hidden_ids();
		if ( null !== $projects ) {
			// Клиенту скрытое от клиентов не находится, как архивное: те же исключения в запросах (№ 285).
			$hidden += Nodes::client_closed_ids( $projects );
		}

		$scope = array(
			'user'     => $user_id,
			'manage'   => office_can_manage( $user_id ),
			'projects' => $projects,
			'hidden'   => $hidden,
			'archive'  => $archive,
		);

		$engine = 'fulltext';
		$found  = self::collect( $terms, $scope, $limit, true );
		if ( null === $found ) {
			// FULLTEXT недоступен (индекс не создан или сервер отказал): те же условия через LIKE.
			$engine = 'like';
			$found  = self::collect( $terms, $scope, $limit, false );
		}
		$found = $found ?? array(
			'nodes'   => array(),
			'notes'   => array(),
			'cards'   => array(),
			'prompts' => array(),
		);

		$ctx = array(
			'user'   => $user_id,
			'hidden' => $scope['hidden'],
			'maps'   => array(),
			'access' => array(),
		);

		$groups = array();
		foreach ( array( 'nodes', 'notes', 'cards', 'prompts' ) as $group ) {
			$rows  = $found[ $group ];
			$more  = count( $rows ) > $limit;
			$rows  = array_slice( $rows, 0, $limit );
			$items = array();
			foreach ( $rows as $row ) {
				$item = match ( $group ) {
					'nodes'   => self::node_item( $row, $ctx ),
					'prompts' => self::prompt_item( $row, $ctx ),
					default   => self::note_item( $row, $ctx ),
				};
				if ( $item ) {
					$items[] = $item;
				}
			}
			$groups[ $group ] = array(
				'items' => $items,
				'more'  => $more,
			);
		}

		return array(
			'q'       => $q,
			'terms'   => $terms,
			'engine'  => $engine,
			'archive' => $archive,
			'limit'   => $limit,
			'nodes'   => $groups['nodes'],
			'notes'   => $groups['notes'],
			'cards'   => $groups['cards'],
			'prompts' => $groups['prompts'],
		);
	}

	/**
	 * Четыре запроса. null — FULLTEXT дал ошибку SQL.
	 *
	 * @param string[]            $terms Основы слов.
	 * @param array<string,mixed> $scope Права, скрытые узлы, флажок архива.
	 * @param int                 $limit Размер группы.
	 * @param bool                $ft    Использовать FULLTEXT.
	 * @return array<string,list<array<string,mixed>>>|null
	 */
	private static function collect( array $terms, array $scope, int $limit, bool $ft ): ?array {
		global $wpdb;
		self::$failed = false;
		$wpdb->suppress_errors( true );
		try {
			$out = array(
				'nodes'   => self::query_nodes( $terms, $scope, $limit + 1, $ft ),
				'notes'   => self::query_notes( $terms, $scope, $limit + 1, $ft, false ),
				'cards'   => $scope['manage'] ? self::query_notes( $terms, $scope, $limit + 1, $ft, true ) : array(),
				'prompts' => $scope['manage'] ? self::query_prompts( $terms, $scope, $limit + 1, $ft ) : array(),
			);
		} finally {
			$wpdb->suppress_errors( false );
		}
		return self::$failed && $ft ? null : $out;
	}

	/**
	 * Выполняет выборку и запоминает отказ базы: после следующего запроса last_error уже сбросится.
	 *
	 * @param string           $sql  Запрос с плейсхолдерами.
	 * @param array<int,mixed> $args Значения.
	 * @return list<array<string,mixed>>
	 */
	private static function fetch( string $sql, array $args ): array {
		global $wpdb;
		$rows = $wpdb->get_results( $wpdb->prepare( $sql, $args ), ARRAY_A );
		if ( '' !== $wpdb->last_error ) {
			self::$failed = true;
			return array();
		}
		return $rows ? $rows : array();
	}

	/**
	 * Условия по словам: FULLTEXT для слов, которые индекс знает, LIKE для остальных.
	 *
	 * @param string[] $terms   Основы слов.
	 * @param string   $fulltext Столбцы MATCH() в порядке индекса.
	 * @param string[] $columns Столбцы для LIKE.
	 * @param bool     $ft      Использовать FULLTEXT.
	 * @return array{where:string,args:list<string>,score:string,score_args:list<string>}
	 */
	private static function conditions( array $terms, string $fulltext, array $columns, bool $ft ): array {
		global $wpdb;
		$min     = max( 3, self::min_token() );
		$against = array();
		$where   = array();
		$args    = array();

		foreach ( $terms as $term ) {
			if ( $ft && Text::length( $term ) >= $min && ! in_array( $term, self::STOPWORDS, true ) ) {
				$against[] = '+' . $term . '*';
				continue;
			}
			$parts = array();
			foreach ( $columns as $column ) {
				foreach ( self::WORD_STARTS as $before ) {
					$parts[] = "$column LIKE %s";
					$args[]  = ( '' === $before ? '' : '%' ) . $wpdb->esc_like( $before . $term ) . '%';
				}
			}
			$where[] = '(' . implode( ' OR ', $parts ) . ')';
		}

		$score      = '0';
		$score_args = array();
		if ( $against ) {
			$expr = implode( ' ', $against );
			array_unshift( $where, "MATCH($fulltext) AGAINST (%s IN BOOLEAN MODE)" );
			array_unshift( $args, $expr );
			$score      = "MATCH($fulltext) AGAINST (%s IN BOOLEAN MODE)";
			$score_args = array( $expr );
		}

		return array(
			'where'      => implode( ' AND ', $where ),
			'args'       => $args,
			'score'      => $score,
			'score_args' => $score_args,
		);
	}

	/**
	 * Узлы по названию.
	 *
	 * @param string[]            $terms Основы слов.
	 * @param array<string,mixed> $scope Права и архив.
	 * @param int                 $limit Размер выборки.
	 * @param bool                $ft    Использовать FULLTEXT.
	 * @return list<array<string,mixed>>
	 */
	private static function query_nodes( array $terms, array $scope, int $limit, bool $ft ): array {
		$nodes = Schema::table( 'nodes' );
		$cond  = self::conditions( $terms, 'n.title', array( 'n.title' ), $ft );

		$sql  = "SELECT n.id, n.project_id, n.parent_id, n.depth, n.title, n.status, n.is_archived, {$cond['score']} AS score FROM $nodes n WHERE {$cond['where']}";
		$args = array_merge( $cond['score_args'], $cond['args'] );
		if ( null !== $scope['projects'] ) {
			$sql .= ' AND n.project_id IN (' . Db::ids( $scope['projects'] ) . ')';
		}
		if ( ! $scope['archive'] && $scope['hidden'] ) {
			$sql .= ' AND n.id NOT IN (' . Db::ids( array_keys( $scope['hidden'] ) ) . ')';
		}
		$sql   .= ' ORDER BY score DESC, n.depth, n.updated_at DESC, n.id DESC LIMIT %d';
		$args[] = $limit;

		return self::fetch( $sql, $args );
	}

	/**
	 * Заметки задач и проектов (scope = task) или карточки стен (wall, reference).
	 *
	 * @param string[]            $terms Основы слов.
	 * @param array<string,mixed> $scope Права и архив.
	 * @param int                 $limit Размер выборки.
	 * @param bool                $ft    Использовать FULLTEXT.
	 * @param bool                $cards Карточки стен, а не заметки.
	 * @return list<array<string,mixed>>
	 */
	private static function query_notes( array $terms, array $scope, int $limit, bool $ft, bool $cards ): array {
		$notes = Schema::table( 'notes' );
		$cond  = self::conditions( $terms, 'n.title, n.content_text', array( 'n.title', 'n.content_text' ), $ft );

		$place = self::place( $terms, 'n.title', 'n.content_text' );

		$scopes = $cards ? ( $scope['manage'] ? "n.scope IN ('wall', 'reference')" : "n.scope = 'wall'" ) : "n.scope = 'task'";

		$shown = $scope['manage'] ? '' : ' AND n.client_visible = 1';
		$sql   = "SELECT n.id, n.scope, n.project_id, n.node_id, n.title, n.card_type, {$cond['score']} AS score,
			{$place['sql']}
			FROM $notes n WHERE {$cond['where']} AND $scopes$shown";
		$args  = array_merge( $cond['score_args'], $place['args'], $cond['args'] );
		if ( null !== $scope['projects'] ) {
			$sql .= ' AND n.project_id IN (' . Db::ids( $scope['projects'] ) . ')';
		}
		if ( ! $scope['archive'] && $scope['hidden'] ) {
			$sql .= ' AND (n.node_id IS NULL OR n.node_id NOT IN (' . Db::ids( array_keys( $scope['hidden'] ) ) . '))';
		}
		$sql   .= ' ORDER BY title_hit DESC, score DESC, n.updated_at DESC, n.id DESC LIMIT %d';
		$args[] = $limit;

		return self::fetch( $sql, $args );
	}

	/**
	 * Промты досок: название и текст. Только у задач с признаком доски; вызывается только для office_manage.
	 *
	 * @param string[]            $terms Основы слов.
	 * @param array<string,mixed> $scope Права и архив.
	 * @param int                 $limit Размер выборки.
	 * @param bool                $ft    Использовать FULLTEXT.
	 * @return list<array<string,mixed>>
	 */
	private static function query_prompts( array $terms, array $scope, int $limit, bool $ft ): array {
		$prompts = Schema::table( 'prompt_items' );
		$nodes   = Schema::table( 'nodes' );
		$cond    = self::conditions( $terms, 'p.title, p.text', array( 'p.title', 'p.text' ), $ft );
		$place   = self::place( $terms, 'p.title', 'p.text' );

		$sql  = "SELECT p.id, p.node_id, p.kind, p.title, t.project_id, {$cond['score']} AS score,
			{$place['sql']}
			FROM $prompts p JOIN $nodes t ON t.id = p.node_id WHERE {$cond['where']} AND t.has_board = 1";
		$args = array_merge( $cond['score_args'], $place['args'], $cond['args'] );
		if ( null !== $scope['projects'] ) {
			$sql .= ' AND t.project_id IN (' . Db::ids( $scope['projects'] ) . ')';
		}
		if ( ! $scope['archive'] && $scope['hidden'] ) {
			$sql .= ' AND p.node_id NOT IN (' . Db::ids( array_keys( $scope['hidden'] ) ) . ')';
		}
		$sql   .= ' ORDER BY title_hit DESC, score DESC, p.updated_at DESC, p.id DESC LIMIT %d';
		$args[] = $limit;

		return self::fetch( $sql, $args );
	}

	/**
	 * Столбцы выборки для фрагмента: совпадение в заголовке, положение первого найденного слова в тексте, длина текста и сам фрагмент.
	 *
	 * @param string[] $terms Основы слов.
	 * @param string   $title Столбец заголовка.
	 * @param string   $text  Столбец текста.
	 * @return array{sql:string,args:list<string>}
	 */
	private static function place( array $terms, string $title, string $text ): array {
		global $wpdb;
		$locate      = array();
		$locate_args = array();
		$title_hit   = array();
		$hit_args    = array();
		foreach ( $terms as $term ) {
			$locate[]      = "IF(LOCATE(%s, $text) = 0, 2147483647, LOCATE(%s, $text))";
			$locate_args[] = $term;
			$locate_args[] = $term;
			$title_hit[]   = "$title LIKE %s";
			$hit_args[]    = '%' . $wpdb->esc_like( $term ) . '%';
		}
		$pos = 1 === count( $locate )
			? 'COALESCE(NULLIF(' . $locate[0] . ', 2147483647), 1)'
			: 'COALESCE(NULLIF(LEAST(' . implode( ', ', $locate ) . '), 2147483647), 1)';

		return array(
			'sql'  => 'COALESCE(' . implode( ' AND ', $title_hit ) . ", 0) AS title_hit,
			$pos AS pos, CHAR_LENGTH($text) AS len,
			SUBSTRING($text, GREATEST(1, $pos - " . self::SNIPPET_BEFORE . '), ' . self::SNIPPET_LENGTH . ') AS snippet',
			'args' => array_merge( $hit_args, $locate_args, $locate_args ),
		);
	}

	/**
	 * Узлы проектов, которые не видны без архива: сами в архиве или внутри архивного узла. Архивный проект скрывает всё.
	 *
	 * @return array<int,true>
	 */
	public static function hidden_ids(): array {
		global $wpdb;
		$nodes   = Schema::table( 'nodes' );
		$project = $wpdb->get_col( "SELECT DISTINCT project_id FROM $nodes WHERE is_archived = 1" );
		$hidden  = array();
		foreach ( array_map( 'intval', $project ? $project : array() ) as $pid ) {
			$map      = Nodes::project_rows( $pid );
			$children = array();
			$stack    = array();
			foreach ( $map as $row ) {
				$children[ (int) $row['parent_id'] ][] = $row['id'];
				if ( $row['is_archived'] ) {
					$stack[] = $row['id'];
				}
			}
			while ( $stack ) {
				$id = array_pop( $stack );
				if ( isset( $hidden[ $id ] ) ) {
					continue;
				}
				$hidden[ $id ] = true;
				foreach ( $children[ $id ] ?? array() as $child ) {
					$stack[] = $child;
				}
			}
		}
		return $hidden;
	}

	/**
	 * Узлы проекта по id: один запрос на проект за поиск.
	 *
	 * @param array<string,mixed> $ctx Контекст поиска.
	 * @param int                 $pid Проект.
	 * @return array<int,array<string,mixed>>
	 */
	private static function map( array &$ctx, int $pid ): array {
		if ( ! isset( $ctx['maps'][ $pid ] ) ) {
			$ctx['maps'][ $pid ] = Nodes::project_rows( $pid );
		}
		return $ctx['maps'][ $pid ];
	}

	/**
	 * Можно ли читать проект (проверка на каждом результате, как страховка к фильтру в запросе).
	 *
	 * @param array<string,mixed> $ctx Контекст поиска.
	 * @param int                 $pid Проект.
	 */
	private static function readable( array &$ctx, int $pid ): bool {
		if ( ! isset( $ctx['access'][ $pid ] ) ) {
			$ctx['access'][ $pid ] = office_can_read_project( $ctx['user'], $pid );
		}
		return $ctx['access'][ $pid ];
	}

	/**
	 * Звено пути.
	 *
	 * @param array<string,mixed> $row Узел.
	 * @return array{title:string,url:string}
	 */
	private static function crumb( array $row ): array {
		return array(
			'title' => (string) $row['title'],
			'url'   => Nodes::url( $row ),
		);
	}

	/**
	 * Результат-узел.
	 *
	 * @param array<string,mixed> $row Строка запроса.
	 * @param array<string,mixed> $ctx Контекст.
	 * @return array<string,mixed>|null
	 */
	private static function node_item( array $row, array &$ctx ): ?array {
		$id    = (int) $row['id'];
		$pid   = (int) $row['project_id'];
		$depth = (int) $row['depth'];
		if ( ! self::readable( $ctx, $pid ) ) {
			return null;
		}
		$map  = self::map( $ctx, $pid );
		$node = $map[ $id ] ?? null;
		if ( ! $node ) {
			return null;
		}
		$status = $depth >= 2 ? ( in_array( $row['status'], Projects::STATUSES, true ) ? (string) $row['status'] : 'none' ) : null;
		return array(
			'type'       => 'node',
			'kind'       => match ( true ) {
				0 === $depth => 'project',
				1 === $depth => 'direction',
				2 === $depth => 'task',
				default      => 'subtask',
			},
			'id'         => $id,
			'project_id' => $pid,
			'title'      => (string) $row['title'],
			'status'     => $status,
			'url'        => Nodes::url( $node ),
			'path'       => array_map( array( self::class, 'crumb' ), Nodes::ancestors( $id, $map ) ),
			'archived'   => isset( $ctx['hidden'][ $id ] ),
			'snippet'    => '',
		);
	}

	/**
	 * Результат-заметка или карточка.
	 *
	 * @param array<string,mixed> $row Строка запроса.
	 * @param array<string,mixed> $ctx Контекст.
	 * @return array<string,mixed>|null
	 */
	private static function note_item( array $row, array &$ctx ): ?array {
		$id    = (int) $row['id'];
		$scope = (string) $row['scope'];
		$pid   = (int) $row['project_id'];
		$nid   = (int) $row['node_id'];

		$snippet = self::snippet( (string) $row['snippet'], (int) $row['pos'], (int) $row['len'] );
		$item    = array(
			'id'       => $id,
			'title'    => null === $row['title'] || '' === $row['title'] ? null : (string) $row['title'],
			'snippet'  => $snippet,
			'archived' => false,
		);

		if ( 'reference' === $scope ) {
			return $item + array(
				'type'       => 'card',
				'source'     => 'reference',
				'card_type'  => (string) $row['card_type'],
				'project_id' => null,
				'url'        => home_url( '/reference/#card-' . $id ),
				'path'       => array(
					array(
						'title' => 'Справочник',
						'url'   => home_url( '/reference/' ),
					),
				),
			);
		}

		if ( ! self::readable( $ctx, $pid ) ) {
			return null;
		}
		$map  = self::map( $ctx, $pid );
		$node = $map[ $nid ] ?? null;
		if ( ! $node ) {
			return null;
		}
		$item['archived']   = isset( $ctx['hidden'][ $nid ] );
		$item['project_id'] = $pid;

		if ( 'wall' === $scope ) {
			return $item + array(
				'type'      => 'card',
				'source'    => 'wall',
				'card_type' => (string) $row['card_type'],
				'url'       => home_url( '/project/' . $pid . '/wall/#card-' . $id ),
				'path'      => array(
					self::crumb( $node ),
					array(
						'title' => 'Информация',
						'url'   => home_url( '/project/' . $pid . '/wall/' ),
					),
				),
			);
		}

		$path   = array_map( array( self::class, 'crumb' ), Nodes::ancestors( $nid, $map ) );
		$path[] = self::crumb( $node );
		return $item + array(
			'type'    => 'note',
			'node_id' => $nid,
			'url'     => 0 === (int) $node['depth'] ? Nodes::url( $node ) : Nodes::url( $node ) . '#note-' . $id,
			'path'    => $path,
		);
	}

	/**
	 * Результат-промт: ссылка ведёт на доску задачи с якорем промта.
	 *
	 * @param array<string,mixed> $row Строка запроса.
	 * @param array<string,mixed> $ctx Контекст.
	 * @return array<string,mixed>|null
	 */
	private static function prompt_item( array $row, array &$ctx ): ?array {
		$id  = (int) $row['id'];
		$pid = (int) $row['project_id'];
		$nid = (int) $row['node_id'];
		if ( ! office_can_manage( $ctx['user'] ) || ! self::readable( $ctx, $pid ) ) {
			return null;
		}
		$map  = self::map( $ctx, $pid );
		$node = $map[ $nid ] ?? null;
		if ( ! $node ) {
			return null;
		}
		$board  = Nodes::url( $node ) . 'prompts/';
		$path   = array_map( array( self::class, 'crumb' ), Nodes::ancestors( $nid, $map ) );
		$path[] = self::crumb( $node );
		$path[] = array(
			'title' => 'Доска промтов',
			'url'   => $board,
		);
		return array(
			'type'       => 'prompt',
			'kind'       => in_array( $row['kind'], Prompts::KINDS, true ) ? (string) $row['kind'] : 'private',
			'id'         => $id,
			'node_id'    => $nid,
			'project_id' => $pid,
			'title'      => (string) $row['title'],
			'snippet'    => self::snippet( (string) $row['snippet'], (int) $row['pos'], (int) $row['len'] ),
			'url'        => $board . '#prompt-' . $id,
			'path'       => $path,
			'archived'   => isset( $ctx['hidden'][ $nid ] ),
		);
	}

	/**
	 * Фрагмент текста вокруг найденного слова: одна строка, многоточие там, где текст обрезан.
	 *
	 * @param string $text Фрагмент из базы.
	 * @param int    $pos  Положение найденного слова в тексте, с единицы.
	 * @param int    $len  Длина всего текста.
	 */
	private static function snippet( string $text, int $pos, int $len ): string {
		$text = trim( (string) preg_replace( '/\s+/u', ' ', $text ) );
		if ( '' === $text ) {
			return '';
		}
		$from = max( 1, $pos - self::SNIPPET_BEFORE );
		return ( $from > 1 ? '…' : '' ) . $text . ( $from - 1 + self::SNIPPET_LENGTH < $len ? '…' : '' );
	}

	/**
	 * Экранированный текст с подсветкой слов запроса: подсвечивается всё слово, которое начинается с основы.
	 *
	 * @param string   $text  Простой текст.
	 * @param string[] $terms Основы слов из результата поиска.
	 */
	public static function highlight( string $text, array $terms ): string {
		$alts = array();
		foreach ( $terms as $term ) {
			if ( '' !== $term ) {
				$alts[] = strtr(
					preg_quote( $term, '/' ),
					array(
						'е' => '[её]',
						'ё' => '[её]',
					)
				);
			}
		}
		if ( ! $alts ) {
			return esc_html( $text );
		}
		$parts = preg_split( '/((?<![\p{L}\p{N}_])(?:' . implode( '|', $alts ) . ')[\p{L}\p{N}_]*)/iu', $text, -1, PREG_SPLIT_DELIM_CAPTURE );
		if ( false === $parts ) {
			return esc_html( $text );
		}
		$out = '';
		foreach ( $parts as $i => $part ) {
			$out .= 1 === $i % 2 ? '<mark>' . esc_html( $part ) . '</mark>' : esc_html( $part );
		}
		return $out;
	}
}
